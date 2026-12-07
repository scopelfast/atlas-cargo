'use strict';

/**
 * Ocupação física do endereço.
 * Distribui o saldo oficial (NF encerrada + WMS_MOVIMENTO_ESTOQUE).
 * Não grava ledger, não entra na fórmula e não apaga ocupação quando há divergência.
 * Peso e volume do endereço permanecem metadados: o cadastro não tem dado confiável para validá-los.
 */

const { pool } = require('../config/db');
const etiquetaPalete = require('./wms-etiqueta-palete.service');
const { validarAutorizadorComSenha, usuarioTemPrograma } = require('../utils/wms-supervisor-auth');

const PROGRAMA_LIBERAR_MISTURA = 'wms-acondicionamento-liberar-mistura';

const TOL = 1e-6;
const SENTINELA_VALIDADE = '1970-01-01';

function schemaMissing(err) {
  return err && (err.code === '42P01' || err.code === '42703');
}

function texto(v, max) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  return s.slice(0, max);
}

function inteiro(v) {
  if (v == null || String(v).trim() === '') return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

function arredondar(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.round(v);
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function chaveSku(dono, produto) {
  return `${parseInt(dono, 10)}|${parseInt(produto, 10)}`;
}

function qtdPositiva(v) {
  if (v == null || String(v).trim() === '') return { err: 'Informe a quantidade.', status: 400 };
  const n = Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return { err: 'A quantidade deve ser maior que zero.', status: 400 };
  const q = Number(n.toFixed(6));
  if (!(q > 0)) return { err: 'A quantidade deve ser maior que zero.', status: 400 };
  return { ok: q };
}

function dataOuNull(v) {
  if (v == null || String(v).trim() === '') return null;
  const s = String(v).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return { invalida: true };
  const [y, m, d] = s.split('-').map((x) => parseInt(x, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return { invalida: true };
  return s;
}

function loteOuNull(v) {
  const s = texto(v, 60);
  return s || null;
}

function unidadeOuNull(v) {
  if (v == null || String(v).trim() === '') return null;
  const n = parseInt(v, 10);
  if (!Number.isFinite(n) || n <= 0) return { invalida: true };
  return n;
}

function refOpcional(body, nomes) {
  for (const nome of nomes) {
    if (body && body[nome] != null && String(body[nome]).trim() !== '') {
      const n = parseInt(body[nome], 10);
      return Number.isFinite(n) ? n : { invalida: true, campo: nome };
    }
  }
  return null;
}

function saldoOficialFn() {
  return require('./wms-opl-cobertura-estoque.service').saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos;
}

async function comTransacao(trabalho) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await trabalho(client);
    if (r && r.err) {
      await client.query('ROLLBACK');
      return r;
    }
    await client.query('COMMIT');
    return r;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw e;
  } finally {
    client.release();
  }
}

async function travar(client, chave) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1::text)::bigint)', [chave]);
}

async function somaAlocada(db, tenantId, cdDono, cdProduto) {
  const r = await db.query(
    `SELECT COALESCE(SUM("QTD"), 0)::numeric AS q
       FROM "WMS_OCUPACAO_ENDERECO"
      WHERE "TENANT_ID" = $1 AND "CD_DONO" = $2::integer AND "CD_PRODUTO" = $3::integer`,
    [tenantId, cdDono, cdProduto]
  );
  return num(r.rows[0] && r.rows[0].q);
}

async function conciliar(db, tenantId, cdDono, cdProduto) {
  const map = await saldoOficialFn()(tenantId, cdDono, db);
  const saldo = num(map.get(cdProduto));
  const alocado = await somaAlocada(db, tenantId, cdDono, cdProduto);
  const sem = Number((saldo - alocado).toFixed(6));
  return {
    QTD_SALDO_OFICIAL: saldo,
    QTD_ALOCADA: alocado,
    QTD_SEM_ENDERECO: sem,
    DIVERGENCIA_ENDERECAMENTO: sem < -TOL ? 'S' : 'N',
  };
}

function mapOcupacao(row) {
  return {
    CD_OCUPACAO: Number(row.CD_OCUPACAO),
    CD_DONO: Number(row.CD_DONO),
    CD_PRODUTO: Number(row.CD_PRODUTO),
    CD_ENDERECO: Number(row.CD_ENDERECO),
    CODIGO_ENDERECO: row.CODIGO_ENDERECO || '',
    CODIGO_PRODUTO: row.CODIGO_PRODUTO || '',
    NOME_PRODUTO: row.NOME_PRODUTO || '',
    DONO_CODIGO: row.DONO_CODIGO || '',
    DONO_NOME: row.DONO_NOME || '',
    LOTE: row.LOTE || '',
    VALIDADE: row.VALIDADE ? String(row.VALIDADE).slice(0, 10) : '',
    QTD: num(row.QTD),
    CD_UNIDADE: row.CD_UNIDADE != null ? Number(row.CD_UNIDADE) : null,
    DH_ATUALIZACAO: row.DH_ATUALIZACAO || null,
    SG_USER: row.SG_USER || '',
  };
}

function mapMovimento(row) {
  const val = row.VALIDADE ? String(row.VALIDADE).slice(0, 10) : '';
  return {
    CD_MOVIMENTO_ENDERECO: Number(row.CD_MOVIMENTO_ENDERECO),
    TP_MOVIMENTO: row.TP_MOVIMENTO,
    CD_ENDERECO: Number(row.CD_ENDERECO),
    CD_ENDERECO_DESTINO: row.CD_ENDERECO_DESTINO != null ? Number(row.CD_ENDERECO_DESTINO) : null,
    CD_DONO: Number(row.CD_DONO),
    CD_PRODUTO: Number(row.CD_PRODUTO),
    LOTE: row.LOTE || '',
    VALIDADE: val,
    QTD: num(row.QTD),
    CD_UNIDADE: row.CD_UNIDADE != null ? Number(row.CD_UNIDADE) : null,
    MOTIVO: row.MOTIVO || '',
    REF_CD_TAREFA: row.REF_CD_TAREFA != null ? Number(row.REF_CD_TAREFA) : null,
    REF_CD_NFE: row.REF_CD_NFE != null ? Number(row.REF_CD_NFE) : null,
    REF_CD_OPL_ARQUIVO: row.REF_CD_OPL_ARQUIVO != null ? Number(row.REF_CD_OPL_ARQUIVO) : null,
    REF_CD_CARGA: row.REF_CD_CARGA != null ? Number(row.REF_CD_CARGA) : null,
    REF_CD_INVENTARIO: row.REF_CD_INVENTARIO != null ? Number(row.REF_CD_INVENTARIO) : null,
    REF_CD_BAIXA: row.REF_CD_BAIXA != null ? Number(row.REF_CD_BAIXA) : null,
    REF_CD_TRANSFERENCIA: row.REF_CD_TRANSFERENCIA != null ? Number(row.REF_CD_TRANSFERENCIA) : null,
    IDEMPOTENCY_KEY: row.IDEMPOTENCY_KEY,
    SG_USER: row.SG_USER || '',
    DH_REGISTRO: row.DH_REGISTRO || null,
  };
}

async function buscarMovimentoChave(db, tenantId, chave) {
  const r = await db.query(
    `SELECT * FROM "WMS_MOVIMENTO_ENDERECO"
      WHERE "TENANT_ID" = $1 AND "IDEMPOTENCY_KEY" = $2`,
    [tenantId, chave]
  );
  return r.rows[0] || null;
}

async function montarResultado(db, tenantId, mov, idempotente, qtdLinha) {
  const base = mapMovimento(mov);
  const conta = await conciliar(db, tenantId, base.CD_DONO, base.CD_PRODUTO);
  return {
    ok: {
      ...base,
      idempotente: !!idempotente,
      QTD_OCUPACAO: qtdLinha != null ? num(qtdLinha) : null,
      ...conta,
    },
  };
}

function lerComum(body, opts) {
  const b = body || {};
  const cdDono = inteiro(b.CD_DONO != null ? b.CD_DONO : b.cdDono);
  const cdProduto = inteiro(b.CD_PRODUTO != null ? b.CD_PRODUTO : b.cdProduto);
  const cdEndereco = inteiro(b.CD_ENDERECO != null ? b.CD_ENDERECO : b.cdEndereco);
  const chave = texto(b.IDEMPOTENCY_KEY || b.idempotencyKey, 128);
  const qtd = qtdPositiva(b.QTD != null ? b.QTD : (b.qtd != null ? b.qtd : b.quantidade));
  if (qtd.err) return qtd;
  if (cdDono == null || cdProduto == null || cdEndereco == null) {
    return { err: 'Informe dono, produto e endereço.', status: 400 };
  }
  if (!chave) return { err: 'Informe a chave de idempotência.', status: 400 };
  const lote = loteOuNull(b.LOTE != null ? b.LOTE : b.lote);
  const validade = dataOuNull(b.VALIDADE != null ? b.VALIDADE : b.validade);
  if (validade && validade.invalida) return { err: 'Validade inválida. Use AAAA-MM-DD.', status: 400 };
  const unidade = unidadeOuNull(b.CD_UNIDADE != null ? b.CD_UNIDADE : b.cdUnidade);
  if (unidade && unidade.invalida) return { err: 'Unidade logística inválida.', status: 400 };
  const refs = {};
  const mapaRef = [
    ['REF_CD_TAREFA', ['REF_CD_TAREFA', 'refCdTarefa']],
    ['REF_CD_NFE', ['REF_CD_NFE', 'refCdNfe']],
    ['REF_CD_OPL_ARQUIVO', ['REF_CD_OPL_ARQUIVO', 'refCdOplArquivo']],
    ['REF_CD_CARGA', ['REF_CD_CARGA', 'refCdCarga']],
    ['REF_CD_INVENTARIO', ['REF_CD_INVENTARIO', 'refCdInventario']],
    ['REF_CD_BAIXA', ['REF_CD_BAIXA', 'refCdBaixa']],
    ['REF_CD_TRANSFERENCIA', ['REF_CD_TRANSFERENCIA', 'refCdTransferencia']],
  ];
  for (const [dest, nomes] of mapaRef) {
    const ref = refOpcional(b, nomes);
    if (ref && ref.invalida) return { err: 'Referência inválida.', status: 400 };
    refs[dest] = ref;
  }
  let motivo = texto(b.MOTIVO || b.motivo || b.justificativa, 255);
  if (opts && opts.motivoObrigatorio && !motivo) {
    return { err: 'Informe o motivo da retirada.', status: 400 };
  }
  return {
    ok: {
      cdDono,
      cdProduto,
      cdEndereco,
      chave,
      qtd: qtd.ok,
      lote,
      validade: validade || null,
      unidade: unidade || null,
      motivo: motivo || null,
      refs,
    },
  };
}

async function donoDoTenant(db, tenantId, cdDono) {
  const r = await db.query(
    `SELECT "CD_DONO" FROM "WMS_DONO_ESTOQUE"
      WHERE "CD_DONO" = $1::integer AND "TENANT_ID" = $2`,
    [cdDono, tenantId]
  );
  return r.rows[0] || null;
}

async function produtoDoTenant(db, tenantId, cdProduto) {
  const r = await db.query(
    `SELECT "CD_PRODUTO", "CD_DONO" FROM "WMS_PRODUTO_DONO"
      WHERE "CD_PRODUTO" = $1::integer AND "TENANT_ID" = $2`,
    [cdProduto, tenantId]
  );
  return r.rows[0] || null;
}

async function enderecoDoTenant(db, tenantId, cdEndereco) {
  const r = await db.query(
    `SELECT e."CD_ENDERECO", e."FGACTIVE", e."SITUACAO", e."QTD_CAPACIDADE",
            e."FG_MONOPRODUTO", e."FG_MONOLOTE",
            d."FGACTIVE" AS "DEPOSITO_ATIVO"
       FROM "WMS_ENDERECO" e
       JOIN "WMS_DEPOSITO" d
         ON d."CD_DEPOSITO" = e."CD_DEPOSITO" AND d."TENANT_ID" = e."TENANT_ID"
      WHERE e."CD_ENDERECO" = $1::integer AND e."TENANT_ID" = $2`,
    [cdEndereco, tenantId]
  );
  return r.rows[0] || null;
}

async function sincronizarSituacao(client, tenantId, cdEndereco) {
  await client.query(
    `UPDATE "WMS_ENDERECO" e
        SET "SITUACAO" = CASE
              WHEN COALESCE((
                SELECT SUM(o."QTD") FROM "WMS_OCUPACAO_ENDERECO" o
                 WHERE o."TENANT_ID" = e."TENANT_ID" AND o."CD_ENDERECO" = e."CD_ENDERECO"
              ), 0) > 0 THEN 'OCUPADO'
              ELSE 'LIVRE'
            END,
            "COR_SITUACAO" = CASE
              WHEN COALESCE((
                SELECT SUM(o."QTD") FROM "WMS_OCUPACAO_ENDERECO" o
                 WHERE o."TENANT_ID" = e."TENANT_ID" AND o."CD_ENDERECO" = e."CD_ENDERECO"
              ), 0) > 0 THEN 'azul'
              ELSE 'verde'
            END,
            "DH_MAINTENANCE" = CURRENT_TIMESTAMP
      WHERE e."TENANT_ID" = $1
        AND e."CD_ENDERECO" = $2::integer
        AND COALESCE(e."SITUACAO", 'LIVRE') IN ('LIVRE', 'OCUPADO')`,
    [tenantId, cdEndereco]
  );
}

async function ocuparLinha(client, tenantId, sgUser, op, somar) {
  const loteNorm = op.lote || '';
  const valNorm = op.validade || SENTINELA_VALIDADE;
  const unNorm = op.unidade == null ? 0 : op.unidade;
  const atual = await client.query(
    `SELECT "CD_OCUPACAO", "QTD"
       FROM "WMS_OCUPACAO_ENDERECO"
      WHERE "TENANT_ID" = $1
        AND "CD_ENDERECO" = $2::integer
        AND "CD_PRODUTO" = $3::integer
        AND "CD_DONO" = $4::integer
        AND COALESCE("LOTE", '') = $5
        AND COALESCE("VALIDADE", DATE '1970-01-01') = $6::date
        AND COALESCE("CD_UNIDADE", 0) = $7::integer
      FOR UPDATE`,
    [tenantId, op.cdEndereco, op.cdProduto, op.cdDono, loteNorm, valNorm, unNorm]
  );
  if (!atual.rows.length) {
    if (!somar) return { err: 'Não há ocupação deste produto, lote e validade no endereço.', status: 409 };
    const ins = await client.query(
      `INSERT INTO "WMS_OCUPACAO_ENDERECO"
         ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "CD_ENDERECO", "LOTE", "VALIDADE", "QTD", "CD_UNIDADE", "SG_USER")
       VALUES ($1, $2::integer, $3::integer, $4::integer, $5, $6::date, $7::numeric, $8::integer, $9)
       RETURNING "CD_OCUPACAO", "QTD"`,
      [tenantId, op.cdDono, op.cdProduto, op.cdEndereco, op.lote, op.validade, op.qtd.toFixed(6), op.unidade, sgUser || null]
    );
    return { ok: { id: Number(ins.rows[0].CD_OCUPACAO), qtd: num(ins.rows[0].QTD) } };
  }
  const id = Number(atual.rows[0].CD_OCUPACAO);
  const tinha = num(atual.rows[0].QTD);
  if (!somar && op.qtd > tinha + TOL) {
    return { err: 'A ocupação deste endereço não tem quantidade suficiente para a retirada.', status: 409 };
  }
  const delta = somar ? op.qtd : -op.qtd;
  const nova = Number((tinha + delta).toFixed(6));
  if (nova <= TOL) {
    await client.query(`DELETE FROM "WMS_OCUPACAO_ENDERECO" WHERE "CD_OCUPACAO" = $1::bigint`, [id]);
    return { ok: { id, qtd: 0 } };
  }
  const upd = await client.query(
    `UPDATE "WMS_OCUPACAO_ENDERECO"
        SET "QTD" = $2::numeric, "DH_ATUALIZACAO" = CURRENT_TIMESTAMP, "SG_USER" = $3
      WHERE "CD_OCUPACAO" = $1::bigint
      RETURNING "QTD"`,
    [id, nova.toFixed(6), sgUser || null]
  );
  return { ok: { id, qtd: num(upd.rows[0].QTD) } };
}

async function gravarMovimento(client, tenantId, sgUser, tipo, op) {
  const r = await client.query(
    `INSERT INTO "WMS_MOVIMENTO_ENDERECO"
       ("TENANT_ID", "TP_MOVIMENTO", "CD_ENDERECO", "CD_DONO", "CD_PRODUTO", "LOTE", "VALIDADE",
        "QTD", "CD_UNIDADE", "MOTIVO", "REF_CD_TAREFA", "REF_CD_NFE", "REF_CD_OPL_ARQUIVO",
        "REF_CD_CARGA", "REF_CD_INVENTARIO", "REF_CD_BAIXA", "REF_CD_TRANSFERENCIA",
        "IDEMPOTENCY_KEY", "SG_USER")
     VALUES ($1, $2, $3::integer, $4::integer, $5::integer, $6, $7::date, $8::numeric, $9::integer,
             $10, $11::integer, $12::integer, $13::integer, $14::integer, $15::integer, $16::integer,
             $17::integer, $18, $19)
     RETURNING *`,
    [
      tenantId, tipo, op.cdEndereco, op.cdDono, op.cdProduto, op.lote, op.validade,
      op.qtd.toFixed(6), op.unidade, op.motivo,
      op.refs.REF_CD_TAREFA, op.refs.REF_CD_NFE, op.refs.REF_CD_OPL_ARQUIVO,
      op.refs.REF_CD_CARGA, op.refs.REF_CD_INVENTARIO, op.refs.REF_CD_BAIXA,
      op.refs.REF_CD_TRANSFERENCIA, op.chave, sgUser || null,
    ]
  );
  return r.rows[0];
}

async function autorizarMistura(body, tenantId) {
  const b = body || {};
  const login = String(b.autorizadoLogin || b.autorizado_login || '').trim();
  const senha = String(b.autorizadoSenha || b.autorizado_senha || '');
  const justificativa = String(b.justificativaMistura || b.justificativa_mistura || '').trim().slice(0, 180);
  if (!login && !senha && !justificativa) {
    return {
      err: 'Esta posição já tem outro produto. Para colocar mais um, peça autorização.',
      status: 409,
      precisaAutorizacao: true,
    };
  }
  if (!justificativa) return { err: 'Informe a justificativa da autorização.', status: 400 };
  const auth = await validarAutorizadorComSenha(login, senha, tenantId);
  if (!auth.ok) return { err: auth.error, status: 401 };
  const pode = await usuarioTemPrograma(auth.usuario.login, tenantId, PROGRAMA_LIBERAR_MISTURA);
  if (!pode) {
    return {
      err: 'O autorizador não tem permissão para liberar outro produto na mesma posição.',
      status: 403,
    };
  }
  return { ok: ('Mistura autorizada por ' + auth.usuario.login + ': ' + justificativa).slice(0, 255) };
}

async function validarAlvo(client, tenantId, op) {
  const dono = await donoDoTenant(client, tenantId, op.cdDono);
  if (!dono) return { err: 'Dono não encontrado neste tenant.', status: 404 };
  const prod = await produtoDoTenant(client, tenantId, op.cdProduto);
  if (!prod) return { err: 'Produto não encontrado neste tenant.', status: 404 };
  if (Number(prod.CD_DONO) !== op.cdDono) return { err: 'O produto não pertence a este dono.', status: 400 };
  const end = await enderecoDoTenant(client, tenantId, op.cdEndereco);
  if (!end) return { err: 'Endereço não encontrado.', status: 404 };
  return { ok: end };
}

async function alocar(tenantId, sgUser, body) {
  const lido = lerComum(body, { motivoObrigatorio: false });
  if (lido.err) return lido;
  const op = lido.ok;
  return comTransacao(async (client) => {
    await travar(client, `wms-ocup-key|${tenantId}|${op.chave}`);
    await travar(client, `wms-ocup|${tenantId}|${op.cdDono}|${op.cdProduto}`);
    await travar(client, `wms-ocup-end|${tenantId}|${op.cdEndereco}`);
    const ja = await buscarMovimentoChave(client, tenantId, op.chave);
    if (ja) return montarResultado(client, tenantId, ja, true, null);
    const alvo = await validarAlvo(client, tenantId, op);
    if (alvo.err) return alvo;
    const end = alvo.ok;
    if (end.FGACTIVE === 'N' || end.DEPOSITO_ATIVO === 'N') {
      return { err: 'Endereço inativo não aceita alocação.', status: 409 };
    }
    const sit = String(end.SITUACAO || 'LIVRE').trim().toUpperCase();
    if (sit === 'BLOQUEADO' || sit === 'INVENTARIO') {
      return { err: 'Endereço bloqueado ou em inventário não aceita alocação.', status: 409 };
    }
    const conta = await conciliar(client, tenantId, op.cdDono, op.cdProduto);
    if (conta.QTD_SEM_ENDERECO < -TOL) {
      return {
        err: 'Há divergência de endereçamento: a ocupação já supera o saldo oficial. Regularize antes de alocar.',
        status: 409,
      };
    }
    if (op.qtd > conta.QTD_SEM_ENDERECO + TOL) {
      return { err: 'A quantidade ultrapassa o saldo disponível para endereçamento.', status: 409 };
    }
    if (end.QTD_CAPACIDADE != null && String(end.QTD_CAPACIDADE).trim() !== '') {
      const cap = num(end.QTD_CAPACIDADE);
      const tot = await client.query(
        `SELECT COALESCE(SUM("QTD"), 0)::numeric AS q
           FROM "WMS_OCUPACAO_ENDERECO"
          WHERE "TENANT_ID" = $1 AND "CD_ENDERECO" = $2::integer`,
        [tenantId, op.cdEndereco]
      );
      if (num(tot.rows[0].q) + op.qtd > cap + TOL) {
        return { err: 'A quantidade ultrapassa a capacidade do endereço.', status: 409 };
      }
    }
    const outro = await client.query(
      `SELECT 1 FROM "WMS_OCUPACAO_ENDERECO"
        WHERE "TENANT_ID" = $1 AND "CD_ENDERECO" = $2::integer
          AND "CD_PRODUTO" <> $3::integer AND "QTD" > 0
        LIMIT 1`,
      [tenantId, op.cdEndereco, op.cdProduto]
    );
    if (outro.rows.length) {
      const auth = await autorizarMistura(body, tenantId);
      if (auth.err) return auth;
      op.motivo = auth.ok;
    }
    if (end.FG_MONOLOTE === 'S') {
      const outroLote = await client.query(
        `SELECT 1 FROM "WMS_OCUPACAO_ENDERECO"
          WHERE "TENANT_ID" = $1 AND "CD_ENDERECO" = $2::integer AND "CD_PRODUTO" = $3::integer
            AND "QTD" > 0 AND COALESCE("LOTE", '') <> $4
          LIMIT 1`,
        [tenantId, op.cdEndereco, op.cdProduto, op.lote || '']
      );
      if (outroLote.rows.length) {
        return { err: 'Endereço monolote já está ocupado por outro lote deste produto.', status: 409 };
      }
    }
    const linha = await ocuparLinha(client, tenantId, sgUser, op, true);
    if (linha.err) return linha;
    await sincronizarSituacao(client, tenantId, op.cdEndereco);
    const mov = await gravarMovimento(client, tenantId, sgUser, 'ALOCACAO', op);
    let codigoPalete = null;
    try {
      codigoPalete = await etiquetaPalete.garantirUnidadeDoMovimento(client, tenantId, sgUser, mov);
    } catch (e) {
      if (!etiquetaPalete.schemaMissing(e)) throw e;
    }
    const resultado = await montarResultado(client, tenantId, mov, false, linha.ok.qtd);
    if (codigoPalete && resultado.ok) resultado.ok.CODIGO_PALETE = codigoPalete;
    return resultado;
  });
}

async function retirar(tenantId, sgUser, body) {
  const lido = lerComum(body, { motivoObrigatorio: true });
  if (lido.err) return lido;
  const op = lido.ok;
  return comTransacao(async (client) => {
    await travar(client, `wms-ocup-key|${tenantId}|${op.chave}`);
    await travar(client, `wms-ocup|${tenantId}|${op.cdDono}|${op.cdProduto}`);
    await travar(client, `wms-ocup-end|${tenantId}|${op.cdEndereco}`);
    const ja = await buscarMovimentoChave(client, tenantId, op.chave);
    if (ja) return montarResultado(client, tenantId, ja, true, null);
    const alvo = await validarAlvo(client, tenantId, op);
    if (alvo.err) return alvo;
    const linha = await ocuparLinha(client, tenantId, sgUser, op, false);
    if (linha.err) return linha;
    await sincronizarSituacao(client, tenantId, op.cdEndereco);
    const mov = await gravarMovimento(client, tenantId, sgUser, 'RETIRADA', op);
    return montarResultado(client, tenantId, mov, false, linha.ok.qtd);
  });
}

const SELECT_LINHA = `
  SELECT o."CD_OCUPACAO", o."CD_DONO", o."CD_PRODUTO", o."CD_ENDERECO",
         e."CODIGO" AS "CODIGO_ENDERECO",
         o."LOTE", o."VALIDADE", o."QTD", o."CD_UNIDADE", o."DH_ATUALIZACAO", o."SG_USER",
         p."CODIGO" AS "CODIGO_PRODUTO", p."NOME" AS "NOME_PRODUTO",
         dn."CODIGO" AS "DONO_CODIGO", dn."NOME" AS "DONO_NOME"
    FROM "WMS_OCUPACAO_ENDERECO" o
    JOIN "WMS_ENDERECO" e
      ON e."CD_ENDERECO" = o."CD_ENDERECO" AND e."TENANT_ID" = o."TENANT_ID"
    LEFT JOIN "WMS_PRODUTO_DONO" p
      ON p."CD_PRODUTO" = o."CD_PRODUTO" AND p."TENANT_ID" = o."TENANT_ID"
    LEFT JOIN "WMS_DONO_ESTOQUE" dn
      ON dn."CD_DONO" = o."CD_DONO" AND dn."TENANT_ID" = o."TENANT_ID"
`;

async function listarLinhas(db, tenantId, filtros) {
  const f = filtros || {};
  const params = [tenantId];
  let sql = SELECT_LINHA + ` WHERE o."TENANT_ID" = $1`;
  const cdDono = inteiro(f.cdDono);
  const cdProduto = inteiro(f.cdProduto);
  const cdEndereco = inteiro(f.cdEndereco);
  if (cdDono != null) {
    params.push(cdDono);
    sql += ` AND o."CD_DONO" = $${params.length}::integer`;
  }
  if (cdProduto != null) {
    params.push(cdProduto);
    sql += ` AND o."CD_PRODUTO" = $${params.length}::integer`;
  }
  if (cdEndereco != null) {
    params.push(cdEndereco);
    sql += ` AND o."CD_ENDERECO" = $${params.length}::integer`;
  }
  sql += ` ORDER BY e."CODIGO", o."CD_PRODUTO", o."LOTE" NULLS FIRST LIMIT 2000`;
  const r = await db.query(sql, params);
  return (r.rows || []).map(mapOcupacao);
}

async function listarMovimentos(tenantId, filtros) {
  const f = filtros || {};
  const params = [tenantId];
  let sql = `SELECT * FROM "WMS_MOVIMENTO_ENDERECO" WHERE "TENANT_ID" = $1`;
  const cdDono = inteiro(f.cdDono);
  const cdProduto = inteiro(f.cdProduto);
  const cdEndereco = inteiro(f.cdEndereco);
  if (cdDono != null) {
    params.push(cdDono);
    sql += ` AND "CD_DONO" = $${params.length}::integer`;
  }
  if (cdProduto != null) {
    params.push(cdProduto);
    sql += ` AND "CD_PRODUTO" = $${params.length}::integer`;
  }
  if (cdEndereco != null) {
    params.push(cdEndereco);
    sql += ` AND ("CD_ENDERECO" = $${params.length}::integer OR "CD_ENDERECO_DESTINO" = $${params.length}::integer)`;
  }
  sql += ` ORDER BY "DH_REGISTRO" ASC, "CD_MOVIMENTO_ENDERECO" ASC LIMIT 500`;
  const r = await pool.query(sql, params);
  return (r.rows || []).map(mapMovimento);
}

async function consultarOcupacao(tenantId, filtros) {
  const f = filtros || {};
  const cdDono = inteiro(f.cdDono);
  const cdProduto = inteiro(f.cdProduto);
  if (cdDono != null) {
    const dono = await donoDoTenant(pool, tenantId, cdDono);
    if (!dono) return { err: 'Dono não encontrado neste tenant.', status: 404 };
  }
  if (cdProduto != null) {
    const prod = await produtoDoTenant(pool, tenantId, cdProduto);
    if (!prod) return { err: 'Produto não encontrado neste tenant.', status: 404 };
    if (cdDono != null && Number(prod.CD_DONO) !== cdDono) {
      return { err: 'O produto não pertence a este dono.', status: 400 };
    }
  }
  const linhas = await listarLinhas(pool, tenantId, f);
  const movimentos = await listarMovimentos(tenantId, f);
  const out = { linhas, movimentos };
  if (cdDono != null && cdProduto != null) {
    Object.assign(out, await conciliar(pool, tenantId, cdDono, cdProduto));
  }
  return { ok: out };
}

async function consultarOcupacaoEndereco(tenantId, cdEndereco, filtros) {
  const end = await enderecoDoTenant(pool, tenantId, cdEndereco);
  if (!end) return { err: 'Endereço não encontrado.', status: 404 };
  const f = Object.assign({}, filtros || {}, { cdEndereco });
  const linhas = await listarLinhas(pool, tenantId, f);
  const movimentos = await listarMovimentos(tenantId, f);
  const qtd = linhas.reduce((s, l) => s + num(l.QTD), 0);
  return {
    ok: {
      CD_ENDERECO: cdEndereco,
      SITUACAO: end.SITUACAO || 'LIVRE',
      QTD_CAPACIDADE: end.QTD_CAPACIDADE != null ? num(end.QTD_CAPACIDADE) : null,
      QTD_OCUPADA: Number(qtd.toFixed(6)),
      linhas,
      movimentos,
    },
  };
}

async function mapaAlocado(tenantId, cdDonoOpt) {
  const params = [tenantId];
  let sql = `
    SELECT "CD_DONO", "CD_PRODUTO", SUM("QTD")::numeric AS q
      FROM "WMS_OCUPACAO_ENDERECO"
     WHERE "TENANT_ID" = $1`;
  const cdDono = inteiro(cdDonoOpt);
  if (cdDono != null) {
    params.push(cdDono);
    sql += ` AND "CD_DONO" = $${params.length}::integer`;
  }
  sql += ` GROUP BY "CD_DONO", "CD_PRODUTO"`;
  const r = await pool.query(sql, params);
  const map = new Map();
  for (const row of r.rows || []) map.set(chaveSku(row.CD_DONO, row.CD_PRODUTO), num(row.q));
  return map;
}

/**
 * Anexa QTD_ENDERECADA, QTD_SEM_ENDERECO e DIVERGENCIA_ENDERECAMENTO.
 * Usa o saldo já calculado na linha. Não altera saldo, reserva nem disponível.
 * Sem a tabela nova, a quantidade inteira fica sem endereço.
 */
async function anexarOcupacaoNaPosicao(tenantId, cdDonoOpt, linhas) {
  const base = linhas || [];
  if (!base.length) return base;
  let map = new Map();
  try {
    map = await mapaAlocado(tenantId, cdDonoOpt);
  } catch (e) {
    if (!schemaMissing(e)) throw e;
  }
  return base.map((r) => {
    const saldo = num(r.QTD_SALDO_SKU);
    const alocado = num(map.get(chaveSku(r.CD_DONO, r.CD_PRODUTO)));
    const sem = saldo - alocado;
    return {
      ...r,
      QTD_ENDERECADA: arredondar(alocado),
      QTD_SEM_ENDERECO: arredondar(sem),
      DIVERGENCIA_ENDERECAMENTO: sem < -TOL ? 'S' : 'N',
    };
  });
}

module.exports = {
  schemaMissing,
  alocar,
  retirar,
  consultarOcupacao,
  consultarOcupacaoEndereco,
  listarMovimentos,
  anexarOcupacaoNaPosicao,
};
