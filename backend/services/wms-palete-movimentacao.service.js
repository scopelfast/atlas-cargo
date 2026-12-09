'use strict';

/**
 * Movimenta e consome o palete físico.
 * Não grava WMS_MOVIMENTO_ESTOQUE. O saldo oficial continua na expedição.
 * Palete completo na carga sai do endereço. Sobra ganha outra etiqueta e fica ABERTA
 * até o acondicionamento devolver a posição.
 */

const { pool } = require('../config/db');

const TOL = 1e-6;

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

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function dataSql(v) {
  if (!v) return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const s = String(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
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

function mapPalete(row) {
  if (!row) return null;
  return {
    CD_UNIDADE: Number(row.CD_UNIDADE),
    CODIGO: row.CODIGO,
    QTD: num(row.QTD),
    LOTE: row.LOTE || '',
    VALIDADE: row.VALIDADE ? String(row.VALIDADE).slice(0, 10) : '',
    ST_UNIDADE: row.ST_UNIDADE,
    CD_ENDERECO: row.CD_ENDERECO != null ? Number(row.CD_ENDERECO) : null,
    POSICAO: row.POSICAO || '',
    CD_DONO: Number(row.CD_DONO),
    DONO: [row.DONO_COD, row.DONO_NOME].filter(Boolean).join(' — '),
    CD_PRODUTO: Number(row.CD_PRODUTO),
    codigoProduto: row.SKU || '',
    descricao: row.NOME || '',
    REF_CD_CARGA: row.REF_CD_CARGA != null ? Number(row.REF_CD_CARGA) : null,
    CD_UNIDADE_ORIGEM: row.CD_UNIDADE_ORIGEM != null ? Number(row.CD_UNIDADE_ORIGEM) : null,
    NUMERO_NF: row.NUMERO_NF || '',
    nItem: row.N_ITEM != null ? Number(row.N_ITEM) : null,
  };
}

const SQL_PALETE = `
  SELECT u.*,
         e."CODIGO" AS "POSICAO",
         p."CODIGO" AS "SKU", p."NOME",
         d."CODIGO" AS "DONO_COD", d."NOME" AS "DONO_NOME",
         n."NUMERO_NF"
    FROM "WMS_UNIDADE_LOGISTICA" u
    JOIN "WMS_PRODUTO_DONO" p
      ON p."CD_PRODUTO" = u."CD_PRODUTO" AND p."TENANT_ID" = u."TENANT_ID"
    JOIN "WMS_DONO_ESTOQUE" d
      ON d."CD_DONO" = u."CD_DONO" AND d."TENANT_ID" = u."TENANT_ID"
    LEFT JOIN "WMS_ENDERECO" e
      ON e."CD_ENDERECO" = u."CD_ENDERECO" AND e."TENANT_ID" = u."TENANT_ID"
    LEFT JOIN "WMS_NFE_ENTRADA" n
      ON n."CD_NFE" = u."REF_CD_NFE" AND n."TENANT_ID" = u."TENANT_ID"
`;

async function lerPalete(db, tenantId, codigo) {
  const r = await db.query(
    SQL_PALETE + ` WHERE u."TENANT_ID" = $1 AND UPPER(u."CODIGO") = UPPER($2)`,
    [tenantId, codigo]
  );
  return r.rows[0] || null;
}

async function lerPorId(db, tenantId, id) {
  const r = await db.query(
    SQL_PALETE + ` WHERE u."TENANT_ID" = $1 AND u."CD_UNIDADE" = $2::integer`,
    [tenantId, id]
  );
  return r.rows[0] || null;
}

async function sincronizarSituacao(client, tenantId, cdEndereco) {
  if (cdEndereco == null) return;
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

async function ajustarOcupacao(client, tenantId, sgUser, palete, cdEndereco, qtd, somar) {
  const loteNorm = palete.LOTE || '';
  const valNorm = dataSql(palete.VALIDADE) || '1970-01-01';
  const atual = await client.query(
    `SELECT "CD_OCUPACAO", "QTD"
       FROM "WMS_OCUPACAO_ENDERECO"
      WHERE "TENANT_ID" = $1 AND "CD_ENDERECO" = $2::integer AND "CD_PRODUTO" = $3::integer
        AND "CD_DONO" = $4::integer
        AND COALESCE("LOTE", '') = $5
        AND COALESCE("VALIDADE", DATE '1970-01-01') = $6::date
        AND COALESCE("CD_UNIDADE", 0) = 0
      FOR UPDATE`,
    [tenantId, cdEndereco, palete.CD_PRODUTO, palete.CD_DONO, loteNorm, valNorm]
  );
  if (!atual.rows.length) {
    if (!somar) return { err: 'Não há ocupação deste palete no endereço de origem.', status: 409 };
    await client.query(
      `INSERT INTO "WMS_OCUPACAO_ENDERECO"
         ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "CD_ENDERECO", "LOTE", "VALIDADE", "QTD", "SG_USER")
       VALUES ($1, $2::integer, $3::integer, $4::integer, $5, $6::date, $7::numeric, $8)`,
      [
        tenantId, palete.CD_DONO, palete.CD_PRODUTO, cdEndereco,
        palete.LOTE || null, dataSql(palete.VALIDADE), qtd.toFixed(6), sgUser || null,
      ]
    );
    return { ok: true };
  }
  const id = atual.rows[0].CD_OCUPACAO;
  const tinha = num(atual.rows[0].QTD);
  if (!somar && qtd > tinha + TOL) {
    return { err: 'A ocupação do endereço é menor que a quantidade do palete.', status: 409 };
  }
  const nova = Number((tinha + (somar ? qtd : -qtd)).toFixed(6));
  if (nova <= TOL) {
    await client.query(`DELETE FROM "WMS_OCUPACAO_ENDERECO" WHERE "CD_OCUPACAO" = $1::bigint`, [id]);
  } else {
    await client.query(
      `UPDATE "WMS_OCUPACAO_ENDERECO"
          SET "QTD" = $2::numeric, "DH_ATUALIZACAO" = CURRENT_TIMESTAMP, "SG_USER" = $3
        WHERE "CD_OCUPACAO" = $1::bigint`,
      [id, nova.toFixed(6), sgUser || null]
    );
  }
  return { ok: true };
}

async function gravarMovimento(client, tenantId, sgUser, tipo, palete, qtd, extra) {
  const x = extra || {};
  await client.query(
    `INSERT INTO "WMS_MOVIMENTO_ENDERECO"
       ("TENANT_ID", "TP_MOVIMENTO", "CD_ENDERECO", "CD_ENDERECO_DESTINO", "CD_DONO", "CD_PRODUTO",
        "LOTE", "VALIDADE", "QTD", "MOTIVO", "REF_CD_CARGA", "REF_CD_NFE", "IDEMPOTENCY_KEY", "SG_USER")
     VALUES ($1, $2, $3::integer, $4::integer, $5::integer, $6::integer, $7, $8::date, $9::numeric,
             $10, $11::integer, $12::integer, $13, $14)`,
    [
      tenantId, tipo, x.cdEndereco, x.cdDestino || null, palete.CD_DONO, palete.CD_PRODUTO,
      palete.LOTE || null, dataSql(palete.VALIDADE), qtd.toFixed(6),
      x.motivo || null, x.cdCarga || null, palete.REF_CD_NFE || null, x.chave, sgUser || null,
    ]
  );
}

async function enderecoAtivo(client, tenantId, cdEndereco) {
  const r = await client.query(
    `SELECT e."CD_ENDERECO", e."CODIGO", e."FGACTIVE", e."SITUACAO", e."QTD_CAPACIDADE",
            e."FG_MONOPRODUTO", e."FG_MONOLOTE", d."FGACTIVE" AS "DEPOSITO_ATIVO"
       FROM "WMS_ENDERECO" e
       JOIN "WMS_DEPOSITO" d
         ON d."CD_DEPOSITO" = e."CD_DEPOSITO" AND d."TENANT_ID" = e."TENANT_ID"
      WHERE e."CD_ENDERECO" = $1::integer AND e."TENANT_ID" = $2`,
    [cdEndereco, tenantId]
  );
  const end = r.rows[0];
  if (!end) return { err: 'Endereço não encontrado.', status: 404 };
  if (end.FGACTIVE === 'N' || end.DEPOSITO_ATIVO === 'N') {
    return { err: 'Endereço inativo não recebe palete.', status: 409 };
  }
  const sit = String(end.SITUACAO || 'LIVRE').trim().toUpperCase();
  if (sit === 'BLOQUEADO' || sit === 'INVENTARIO') {
    return { err: 'Endereço bloqueado ou em inventário não recebe palete.', status: 409 };
  }
  return { ok: end };
}

async function cabeNoEndereco(client, tenantId, end, palete, qtd) {
  if (end.QTD_CAPACIDADE != null && String(end.QTD_CAPACIDADE).trim() !== '') {
    const cap = num(end.QTD_CAPACIDADE);
    const tot = await client.query(
      `SELECT COALESCE(SUM("QTD"), 0)::numeric AS q
         FROM "WMS_OCUPACAO_ENDERECO"
        WHERE "TENANT_ID" = $1 AND "CD_ENDERECO" = $2::integer`,
      [tenantId, end.CD_ENDERECO]
    );
    if (num(tot.rows[0].q) + qtd > cap + TOL) {
      return { err: 'A quantidade ultrapassa a capacidade do endereço.', status: 409 };
    }
  }
  const outro = await client.query(
    `SELECT 1 FROM "WMS_OCUPACAO_ENDERECO"
      WHERE "TENANT_ID" = $1 AND "CD_ENDERECO" = $2::integer
        AND "CD_PRODUTO" <> $3::integer AND "QTD" > 0
      LIMIT 1`,
    [tenantId, end.CD_ENDERECO, palete.CD_PRODUTO]
  );
  if (outro.rows.length) {
    return { err: 'Este endereço já tem outro produto. Escolha outra posição.', status: 409 };
  }
  if (end.FG_MONOLOTE === 'S') {
    const outroLote = await client.query(
      `SELECT 1 FROM "WMS_OCUPACAO_ENDERECO"
        WHERE "TENANT_ID" = $1 AND "CD_ENDERECO" = $2::integer AND "CD_PRODUTO" = $3::integer
          AND "QTD" > 0 AND COALESCE("LOTE", '') <> $4
        LIMIT 1`,
      [tenantId, end.CD_ENDERECO, palete.CD_PRODUTO, palete.LOTE || '']
    );
    if (outroLote.rows.length) {
      return { err: 'Endereço monolote já está ocupado por outro lote deste produto.', status: 409 };
    }
  }
  return { ok: true };
}

async function cargaAberta(client, tenantId, cdCarga) {
  const r = await client.query(
    `SELECT c."CD_CARGA", c."ST_CARGA", e."ST_EXPEDICAO"
       FROM "WMS_CARGA_PROGRAMADA" c
       LEFT JOIN "WMS_EXPEDICAO_CARGA" e
         ON e."CD_CARGA" = c."CD_CARGA" AND e."TENANT_ID" = c."TENANT_ID"
      WHERE c."TENANT_ID" = $1 AND c."CD_CARGA" = $2::integer`,
    [tenantId, cdCarga]
  );
  const carga = r.rows[0];
  if (!carga) return { err: 'Carga não encontrada.', status: 404 };
  const st = String(carga.ST_EXPEDICAO || '').toUpperCase();
  if (st === 'EM_EXPEDICAO' || st === 'EXPEDIDA') {
    return { err: 'A expedição desta carga já começou. Não dá para atrelar palete.', status: 409 };
  }
  return { ok: carga };
}

async function novoCodigo(client) {
  const seq = await client.query(`SELECT nextval('seq_wms_unidade_codigo') AS n`);
  return 'PLT' + String(seq.rows[0].n).padStart(6, '0');
}

async function buscar(tenantId, codigo) {
  const cod = texto(codigo, 32);
  if (!cod) return { err: 'Informe o código do palete.', status: 400 };
  const row = await lerPalete(pool, tenantId, cod);
  if (!row) return { err: 'Palete não encontrado.', status: 404 };
  return { ok: mapPalete(row) };
}

async function listar(tenantId, filtros) {
  const f = filtros || {};
  const params = [tenantId];
  let sql = SQL_PALETE + ` WHERE u."TENANT_ID" = $1 AND u."ST_UNIDADE" <> 'CANCELADA'`;
  if (f.situacao) {
    params.push(texto(f.situacao, 20).toUpperCase());
    sql += ` AND u."ST_UNIDADE" = $${params.length}`;
  }
  if (f.cdCarga != null && f.cdCarga !== '') {
    params.push(inteiro(f.cdCarga));
    sql += ` AND u."REF_CD_CARGA" = $${params.length}::integer`;
  }
  sql += ` ORDER BY u."CD_UNIDADE" DESC LIMIT 200`;
  const r = await pool.query(sql, params);
  return { ok: (r.rows || []).map(mapPalete) };
}

async function mover(tenantId, sgUser, body) {
  const b = body || {};
  const codigo = texto(b.codigo || b.CODIGO, 32);
  const cdDestino = inteiro(b.cdEndereco || b.CD_ENDERECO);
  const chave = texto(b.IDEMPOTENCY_KEY || b.idempotencyKey, 128);
  if (!codigo) return { err: 'Informe o código do palete.', status: 400 };
  if (cdDestino == null) return { err: 'Informe o endereço de destino.', status: 400 };
  if (!chave) return { err: 'Informe a chave de idempotência.', status: 400 };
  return comTransacao(async (client) => {
    await travar(client, `wms-palete|${tenantId}|${codigo.toUpperCase()}`);
    const ja = await client.query(
      `SELECT 1 FROM "WMS_MOVIMENTO_ENDERECO"
        WHERE "TENANT_ID" = $1 AND "IDEMPOTENCY_KEY" = $2`,
      [tenantId, chave]
    );
    const palete = await lerPalete(client, tenantId, codigo);
    if (!palete) return { err: 'Palete não encontrado.', status: 404 };
    if (ja.rowCount) return { ok: { palete: mapPalete(palete), idempotente: true } };
    if (String(palete.ST_UNIDADE) !== 'ARMAZENADA' || palete.CD_ENDERECO == null) {
      return { err: 'Só um palete armazenado numa posição pode mudar de endereço.', status: 409 };
    }
    if (Number(palete.CD_ENDERECO) === cdDestino) {
      return { err: 'O palete já está neste endereço.', status: 400 };
    }
    const dest = await enderecoAtivo(client, tenantId, cdDestino);
    if (dest.err) return dest;
    const cabe = await cabeNoEndereco(client, tenantId, dest.ok, palete, num(palete.QTD));
    if (cabe.err) return cabe;
    const saiu = await ajustarOcupacao(client, tenantId, sgUser, palete, palete.CD_ENDERECO, num(palete.QTD), false);
    if (saiu.err) return saiu;
    const entrou = await ajustarOcupacao(client, tenantId, sgUser, palete, cdDestino, num(palete.QTD), true);
    if (entrou.err) return entrou;
    await client.query(
      `UPDATE "WMS_UNIDADE_LOGISTICA"
          SET "CD_ENDERECO" = $3::integer, "DH_MAINTENANCE" = CURRENT_TIMESTAMP, "SG_USER" = $4
        WHERE "TENANT_ID" = $1 AND "CD_UNIDADE" = $2::integer`,
      [tenantId, palete.CD_UNIDADE, cdDestino, sgUser || null]
    );
    await gravarMovimento(client, tenantId, sgUser, 'TRANSFERENCIA', palete, num(palete.QTD), {
      cdEndereco: palete.CD_ENDERECO,
      cdDestino,
      motivo: 'Mudança de endereço do palete ' + palete.CODIGO,
      chave,
    });
    await sincronizarSituacao(client, tenantId, palete.CD_ENDERECO);
    await sincronizarSituacao(client, tenantId, cdDestino);
    const atual = await lerPorId(client, tenantId, palete.CD_UNIDADE);
    return { ok: { palete: mapPalete(atual), idempotente: false } };
  });
}

function canonCodigo(v) {
  return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function qtdLinhaNota(ln) {
  if (!ln) return 0;
  const bruto = ln.qCom != null && String(ln.qCom).trim() !== '' ? ln.qCom : (ln.quantidade != null ? ln.quantidade : ln.qTrib);
  return num(String(bruto == null ? '' : bruto).replace(',', '.'));
}

async function codigosQueALinhaAtende(db, tenantId, cdDono, cProd) {
  const cru = canonCodigo(cProd);
  const set = new Set();
  if (cru) set.add(cru);
  if (!cru) return set;
  const existe = await db.query(
    `SELECT 1
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'WMS_DEPARA_PRODUTO'`
  );
  if (!existe.rowCount) return set;
  const r = await db.query(
    `SELECT "CODIGO_INTERNO"
       FROM "WMS_DEPARA_PRODUTO"
      WHERE "TENANT_ID" = $1
        AND "CD_DONO" = $2::integer
        AND COALESCE(TRIM(UPPER("FGACTIVE")), 'S') = 'S'
        AND UPPER(regexp_replace(COALESCE("CODIGO_EXTERNO", ''), '[^A-Za-z0-9]', '', 'g')) = $3`,
    [tenantId, cdDono, cru]
  );
  for (const row of r.rows) {
    const interno = canonCodigo(row.CODIGO_INTERNO);
    if (interno) set.add(interno);
  }
  return set;
}

async function medirSaida(db, tenantId, palete, cdCarga) {
  const nfs = await db.query(
    `SELECT n."CD_DONO", n."LINHAS_JSON", n."NUMERO_NF"
       FROM "WMS_CARGA_PROGRAMADA_NFE" j
       JOIN "WMS_NFE_SAIDA" n
         ON n."CD_NFE_SAIDA" = j."CD_NFE_SAIDA" AND n."TENANT_ID" = $2
      WHERE j."CD_CARGA" = $1::integer`,
    [cdCarga, tenantId]
  );
  if (!nfs.rows.length) {
    return { err: 'Inclua a NF-e nesta carga antes de ler o palete. A saída não se programa no acondicionamento.', status: 409 };
  }
  const sku = canonCodigo(palete.SKU);
  let pedido = 0;
  let achou = false;
  for (const nota of nfs.rows) {
    if (nota.CD_DONO != null && Number(nota.CD_DONO) !== Number(palete.CD_DONO)) continue;
    const linhas = Array.isArray(nota.LINHAS_JSON) ? nota.LINHAS_JSON : [];
    for (const ln of linhas) {
      const codigos = await codigosQueALinhaAtende(db, tenantId, palete.CD_DONO, ln.cProd || ln.codigo || '');
      if (!codigos.has(sku)) continue;
      const q = qtdLinhaNota(ln);
      if (q > TOL) {
        achou = true;
        pedido += q;
      }
    }
  }
  pedido = Number(pedido.toFixed(6));
  if (!achou || pedido <= TOL) {
    return {
      err: 'O palete ' + palete.CODIGO + ' é ' + (palete.SKU || 'sem código') +
        '. As notas desta carga não pedem esse código. Não sai.',
      status: 409,
    };
  }
  const ja = await db.query(
    `SELECT COALESCE(SUM("QTD"), 0)::numeric AS q
       FROM "WMS_UNIDADE_LOGISTICA"
      WHERE "TENANT_ID" = $1
        AND "REF_CD_CARGA" = $2::integer
        AND "CD_PRODUTO" = $3::integer
        AND "CD_DONO" = $4::integer
        AND "ST_UNIDADE" = 'EXPEDIDA'`,
    [tenantId, cdCarga, palete.CD_PRODUTO, palete.CD_DONO]
  );
  const jaNaCarga = num(ja.rows[0].q);
  const falta = Number((pedido - jaNaCarga).toFixed(6));
  if (falta <= TOL) {
    return {
      err: 'As notas desta carga já estão cobertas por palete para ' + (palete.SKU || 'este código') + '. Não leia outra etiqueta desse produto.',
      status: 409,
    };
  }
  const noPalete = num(palete.QTD);
  const qtdSai = Number(Math.min(noPalete, falta).toFixed(6));
  const sobraQtd = Number((noPalete - qtdSai).toFixed(6));
  const completo = sobraQtd <= TOL;
  let mensagem;
  if (!completo) {
    mensagem = 'A etiqueta ' + palete.CODIGO + ' tem ' + noPalete + ' de ' + (palete.SKU || 'o produto') +
      '. A nota ainda pede ' + falta + '. Saem ' + qtdSai +
      '. A sobra de ' + sobraQtd + ' precisa de outra etiqueta para voltar à estrutura, em Acondicionamento, aba Guardar sobra.';
  } else if (falta - qtdSai > TOL) {
    mensagem = 'A etiqueta confere. Saem as ' + qtdSai + ' deste palete. Ainda faltam ' +
      Number((falta - qtdSai).toFixed(6)) + ' de ' + (palete.SKU || 'o produto') + ' em outra etiqueta.';
  } else {
    mensagem = 'A etiqueta confere com a nota. O palete ' + palete.CODIGO + ' sai inteiro (' + qtdSai + ').';
  }
  return {
    ok: {
      palete: mapPalete(palete),
      pedido,
      jaNaCarga,
      falta,
      qtdSai,
      sobraQtd: completo ? 0 : sobraQtd,
      completo,
      mensagem,
    },
  };
}

async function conferir(tenantId, body) {
  const b = body || {};
  const codigo = texto(b.codigo || b.CODIGO, 32);
  const cdCarga = inteiro(b.cdCarga || b.CD_CARGA);
  if (!codigo) return { err: 'Leia a etiqueta do palete.', status: 400 };
  if (cdCarga == null) return { err: 'Informe a carga.', status: 400 };
  const palete = await lerPalete(pool, tenantId, codigo);
  if (!palete) return { err: 'Palete não encontrado.', status: 404 };
  if (String(palete.ST_UNIDADE) !== 'ARMAZENADA' || palete.CD_ENDERECO == null) {
    return { err: 'Só um palete armazenado pode ser lido na carga.', status: 409 };
  }
  const carga = await cargaAberta(pool, tenantId, cdCarga);
  if (carga.err) return carga;
  return medirSaida(pool, tenantId, palete, cdCarga);
}

async function carregarNaCarga(tenantId, sgUser, body) {
  const b = body || {};
  const codigo = texto(b.codigo || b.CODIGO, 32);
  const cdCarga = inteiro(b.cdCarga || b.CD_CARGA);
  const chave = texto(b.IDEMPOTENCY_KEY || b.idempotencyKey, 128);
  if (!codigo) return { err: 'Informe o código do palete.', status: 400 };
  if (cdCarga == null) return { err: 'Informe a carga.', status: 400 };
  if (!chave) return { err: 'Informe a chave de idempotência.', status: 400 };
  return comTransacao(async (client) => {
    await travar(client, `wms-palete|${tenantId}|${codigo.toUpperCase()}`);
    const palete = await lerPalete(client, tenantId, codigo);
    if (!palete) return { err: 'Palete não encontrado.', status: 404 };
    if (String(palete.IDEMPOTENCY_KEY || '') === chave) {
      const sobraRow = await client.query(
        `SELECT "CD_UNIDADE" FROM "WMS_UNIDADE_LOGISTICA"
          WHERE "TENANT_ID" = $1 AND "IDEMPOTENCY_KEY" = $2`,
        [tenantId, chave + '|SOBRA']
      );
      const sobra = sobraRow.rows[0] ? await lerPorId(client, tenantId, sobraRow.rows[0].CD_UNIDADE) : null;
      return {
        ok: {
          palete: mapPalete(palete),
          sobra: mapPalete(sobra),
          completo: !sobra,
          idempotente: true,
        },
      };
    }
    if (String(palete.ST_UNIDADE) !== 'ARMAZENADA' || palete.CD_ENDERECO == null) {
      return { err: 'Só um palete armazenado pode ser atrelado à carga.', status: 409 };
    }
    const carga = await cargaAberta(client, tenantId, cdCarga);
    if (carga.err) return carga;
    const medido = await medirSaida(client, tenantId, palete, cdCarga);
    if (medido.err) return medido;
    const total = num(palete.QTD);
    const qtd = medido.ok.qtdSai;
    const completo = medido.ok.completo;
    if (b.qtd != null && String(b.qtd).trim() !== '' && Math.abs(num(b.qtd) - qtd) > TOL) {
      return {
        err: 'A quantidade que sai é a da nota (' + qtd + '). A tela não aceita outro número.',
        status: 409,
      };
    }
    const saiu = await ajustarOcupacao(client, tenantId, sgUser, palete, palete.CD_ENDERECO, total, false);
    if (saiu.err) return saiu;
    let sobra = null;
    if (!completo) {
      const resto = Number((total - qtd).toFixed(6));
      const codigoSobra = await novoCodigo(client);
      const ins = await client.query(
        `INSERT INTO "WMS_UNIDADE_LOGISTICA" (
           "TENANT_ID", "CODIGO", "TP_UNIDADE", "CD_DONO", "CD_PRODUTO", "LOTE", "VALIDADE", "QTD",
           "CD_ENDERECO", "REF_CD_NFE", "N_ITEM", "ST_UNIDADE", "CD_UNIDADE_ORIGEM", "IDEMPOTENCY_KEY", "SG_USER"
         ) VALUES (
           $1, $2, 'PALETE', $3::integer, $4::integer, $5, $6::date, $7::numeric,
           NULL, $8::integer, $9::integer, 'ABERTA', $10::integer, $11, $12
         ) RETURNING "CD_UNIDADE"`,
        [
          tenantId, codigoSobra, palete.CD_DONO, palete.CD_PRODUTO,           palete.LOTE || null,
          dataSql(palete.VALIDADE), resto.toFixed(6), palete.REF_CD_NFE || null, palete.N_ITEM,
          palete.CD_UNIDADE, chave + '|SOBRA', sgUser || null,
        ]
      );
      sobra = await lerPorId(client, tenantId, ins.rows[0].CD_UNIDADE);
    }
    await client.query(
      `UPDATE "WMS_UNIDADE_LOGISTICA"
          SET "QTD" = $3::numeric, "ST_UNIDADE" = 'EXPEDIDA', "REF_CD_CARGA" = $4::integer,
              "CD_ENDERECO" = NULL, "IDEMPOTENCY_KEY" = $5,
              "DH_MAINTENANCE" = CURRENT_TIMESTAMP, "SG_USER" = $6
        WHERE "TENANT_ID" = $1 AND "CD_UNIDADE" = $2::integer`,
      [tenantId, palete.CD_UNIDADE, (completo ? total : qtd).toFixed(6), cdCarga, chave, sgUser || null]
    );
    await gravarMovimento(client, tenantId, sgUser, 'RETIRADA', palete, total, {
      cdEndereco: palete.CD_ENDERECO,
      cdCarga,
      motivo: completo
        ? 'Palete ' + palete.CODIGO + ' completo na carga ' + cdCarga
        : 'Palete ' + palete.CODIGO + ' parcial na carga ' + cdCarga + '. Sobra ' + (sobra ? sobra.CODIGO : ''),
      chave,
    });
    await sincronizarSituacao(client, tenantId, palete.CD_ENDERECO);
    const atual = await lerPorId(client, tenantId, palete.CD_UNIDADE);
    return {
      ok: {
        palete: mapPalete(atual),
        sobra: mapPalete(sobra),
        completo,
        idempotente: false,
      },
    };
  });
}

async function reacondicionar(tenantId, sgUser, body) {
  const b = body || {};
  const codigo = texto(b.codigo || b.CODIGO, 32);
  const cdEndereco = inteiro(b.cdEndereco || b.CD_ENDERECO);
  const chave = texto(b.IDEMPOTENCY_KEY || b.idempotencyKey, 128);
  if (!codigo) return { err: 'Informe o código do palete.', status: 400 };
  if (cdEndereco == null) return { err: 'Informe o endereço.', status: 400 };
  if (!chave) return { err: 'Informe a chave de idempotência.', status: 400 };
  return comTransacao(async (client) => {
    await travar(client, `wms-palete|${tenantId}|${codigo.toUpperCase()}`);
    const ja = await client.query(
      `SELECT 1 FROM "WMS_MOVIMENTO_ENDERECO"
        WHERE "TENANT_ID" = $1 AND "IDEMPOTENCY_KEY" = $2`,
      [tenantId, chave]
    );
    const palete = await lerPalete(client, tenantId, codigo);
    if (!palete) return { err: 'Palete não encontrado.', status: 404 };
    if (ja.rowCount) return { ok: { palete: mapPalete(palete), idempotente: true } };
    if (String(palete.ST_UNIDADE) !== 'ABERTA') {
      return { err: 'Este palete não está aguardando volta para a estrutura.', status: 409 };
    }
    const end = await enderecoAtivo(client, tenantId, cdEndereco);
    if (end.err) return end;
    const qtd = num(palete.QTD);
    const cabe = await cabeNoEndereco(client, tenantId, end.ok, palete, qtd);
    if (cabe.err) return cabe;
    const map = await saldoOficialFn()(tenantId, palete.CD_DONO, client);
    const saldo = num(map.get(Number(palete.CD_PRODUTO)));
    const alocado = await client.query(
      `SELECT COALESCE(SUM("QTD"), 0)::numeric AS q
         FROM "WMS_OCUPACAO_ENDERECO"
        WHERE "TENANT_ID" = $1 AND "CD_DONO" = $2::integer AND "CD_PRODUTO" = $3::integer`,
      [tenantId, palete.CD_DONO, palete.CD_PRODUTO]
    );
    const sem = saldo - num(alocado.rows[0].q);
    if (sem < -TOL) {
      return { err: 'A ocupação já supera o saldo oficial. Regularize antes de guardar a sobra.', status: 409 };
    }
    if (qtd > sem + TOL) {
      return { err: 'A sobra ultrapassa o saldo que ainda está sem endereço.', status: 409 };
    }
    const entrou = await ajustarOcupacao(client, tenantId, sgUser, palete, cdEndereco, qtd, true);
    if (entrou.err) return entrou;
    await client.query(
      `UPDATE "WMS_UNIDADE_LOGISTICA"
          SET "CD_ENDERECO" = $3::integer, "ST_UNIDADE" = 'ARMAZENADA',
              "DH_MAINTENANCE" = CURRENT_TIMESTAMP, "SG_USER" = $4
        WHERE "TENANT_ID" = $1 AND "CD_UNIDADE" = $2::integer`,
      [tenantId, palete.CD_UNIDADE, cdEndereco, sgUser || null]
    );
    await gravarMovimento(client, tenantId, sgUser, 'ALOCACAO', palete, qtd, {
      cdEndereco,
      motivo: 'Sobra ' + palete.CODIGO + ' de volta à estrutura',
      chave,
    });
    await sincronizarSituacao(client, tenantId, cdEndereco);
    const atual = await lerPorId(client, tenantId, palete.CD_UNIDADE);
    return { ok: { palete: mapPalete(atual), idempotente: false } };
  });
}

module.exports = {
  schemaMissing,
  buscar,
  listar,
  mover,
  conferir,
  carregarNaCarga,
  reacondicionar,
};
