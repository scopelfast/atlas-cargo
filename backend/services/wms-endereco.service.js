'use strict';

/**
 * Endereço físico informativo.
 * Não grava movimento, não entra na fórmula de saldo e não reserva quantidade.
 */

const { pool } = require('../config/db');

function schemaMissing(err) {
  return err && (err.code === '42P01' || err.code === '42703');
}

function texto(v, max) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  return s.slice(0, max);
}

function fg(v, padrao) {
  const s = String(v == null || String(v).trim() === '' ? padrao : v).trim().toUpperCase();
  return s === 'N' ? 'N' : 'S';
}

function inteiro(v) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

const TIPOS_ENDERECO = new Set([
  'RECEBIMENTO', 'ARMAZENAGEM', 'PICKING', 'PULMAO', 'STAGING',
  'EXPEDICAO', 'CROSSDOCK', 'AVARIA', 'BLOQUEIO',
]);
const SITUACOES_ENDERECO = new Set(['LIVRE', 'OCUPADO', 'BLOQUEADO', 'INVENTARIO']);

let recursosCache = null;

function numeroOpcional(v) {
  if (v == null || String(v).trim() === '') return { ok: null };
  const n = Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(n)) return { err: true };
  return { ok: n };
}

function fgOpcional(v) {
  if (v == null || String(v).trim() === '') return { ok: null };
  const s = String(v).trim().toUpperCase();
  if (s !== 'S' && s !== 'N') return { err: true };
  return { ok: s };
}

function chavePresente(body, nomes) {
  return nomes.some((nome) => body && Object.prototype.hasOwnProperty.call(body, nome));
}

function atributosInformados(body) {
  return chavePresente(body, [
    'TP_ENDERECO', 'tpEndereco', 'SITUACAO', 'situacao',
    'QTD_CAPACIDADE', 'qtdCapacidade', 'PESO_MAX_KG', 'pesoMaxKg',
    'VOLUME_MAX_M3', 'volumeMaxM3', 'FG_MONOPRODUTO', 'fgMonoproduto',
    'FG_MONOLOTE', 'fgMonolote', 'CODIGO_BARRAS', 'codigoBarras',
  ]);
}

function lerAtributosEndereco(body) {
  const b = body || {};
  const tp = texto(b.TP_ENDERECO || b.tpEndereco, 20).toUpperCase();
  if (tp && !TIPOS_ENDERECO.has(tp)) return { err: 'Tipo de endereço inválido.', status: 400 };
  const sit = texto(b.SITUACAO || b.situacao, 20).toUpperCase();
  if (sit && !SITUACOES_ENDERECO.has(sit)) return { err: 'Situação do endereço inválida.', status: 400 };
  const cap = numeroOpcional(b.QTD_CAPACIDADE != null ? b.QTD_CAPACIDADE : b.qtdCapacidade);
  if (cap.err) return { err: 'Capacidade quantitativa inválida.', status: 400 };
  if (cap.ok != null && cap.ok < 0) return { err: 'Capacidade quantitativa não pode ser negativa.', status: 400 };
  const peso = numeroOpcional(b.PESO_MAX_KG != null ? b.PESO_MAX_KG : b.pesoMaxKg);
  if (peso.err) return { err: 'Peso máximo inválido.', status: 400 };
  if (peso.ok != null && peso.ok < 0) return { err: 'Peso máximo não pode ser negativo.', status: 400 };
  const vol = numeroOpcional(b.VOLUME_MAX_M3 != null ? b.VOLUME_MAX_M3 : b.volumeMaxM3);
  if (vol.err) return { err: 'Volume máximo inválido.', status: 400 };
  if (vol.ok != null && vol.ok < 0) return { err: 'Volume máximo não pode ser negativo.', status: 400 };
  const monoP = fgOpcional(b.FG_MONOPRODUTO != null ? b.FG_MONOPRODUTO : b.fgMonoproduto);
  if (monoP.err) return { err: 'Monoproduto deve ser S ou N.', status: 400 };
  const monoL = fgOpcional(b.FG_MONOLOTE != null ? b.FG_MONOLOTE : b.fgMonolote);
  if (monoL.err) return { err: 'Monolote deve ser S ou N.', status: 400 };
  return {
    ok: {
      tp: tp || null,
      sit: sit || null,
      cap: cap.ok,
      peso: peso.ok,
      vol: vol.ok,
      monoP: monoP.ok,
      monoL: monoL.ok,
      barra: texto(b.CODIGO_BARRAS || b.codigoBarras, 40) || null,
    },
  };
}

async function recursosEndereco() {
  if (recursosCache) return recursosCache;
  const r = await pool.query(
    `SELECT c.relname AS tabela, a.attname AS coluna
       FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND a.attnum > 0
        AND NOT a.attisdropped
        AND (
          (c.relname = 'WMS_ENDERECO' AND a.attname = 'TP_ENDERECO')
          OR (c.relname = 'WMS_ENDERECO' AND a.attname = 'COORD_X')
          OR (c.relname = 'WMS_OCUPACAO_ENDERECO' AND a.attname = 'CD_OCUPACAO')
        )`
  );
  const nomes = new Set((r.rows || []).map((row) => row.tabela + '.' + row.coluna));
  recursosCache = {
    colunas: nomes.has('WMS_ENDERECO.TP_ENDERECO'),
    ocupacao: nomes.has('WMS_OCUPACAO_ENDERECO.CD_OCUPACAO'),
    cena: nomes.has('WMS_ENDERECO.COORD_X'),
  };
  return recursosCache;
}

async function sqlSelectEndereco() {
  const rec = await recursosEndereco();
  let extra = '';
  if (rec.colunas) {
    extra += `, e."TP_ENDERECO", e."SITUACAO", e."QTD_CAPACIDADE", e."PESO_MAX_KG",
              e."VOLUME_MAX_M3", e."FG_MONOPRODUTO", e."FG_MONOLOTE", e."CODIGO_BARRAS"`;
  }
  if (rec.cena) {
    extra += `, e."LADO", e."COORD_X", e."COORD_Y", e."COORD_Z",
              e."LARGURA_M", e."PROFUNDIDADE_M", e."ALTURA_M", e."ALTURA_NIVEL_M",
              e."LARGURA_CORREDOR_M", e."DISTANCIA_PREDIOS_M", e."DISTANCIA_RUAS_M",
              e."ROTACAO_Y", e."COR_SITUACAO", e."FG_CAMINHAVEL", e."FG_COLISAO"`;
  }
  if (rec.ocupacao) {
    extra += `, COALESCE((
      SELECT SUM(o."QTD")
        FROM "WMS_OCUPACAO_ENDERECO" o
       WHERE o."TENANT_ID" = e."TENANT_ID" AND o."CD_ENDERECO" = e."CD_ENDERECO"
    ), 0) AS "QTD_OCUPADA"`;
  }
  return `
  SELECT e."CD_ENDERECO", e."CD_DEPOSITO", e."CODIGO", e."SETOR", e."RUA", e."MODULO",
         e."NIVEL", e."POSICAO", e."FGACTIVE", e."OBSERVACAO"${extra},
         d."CODIGO" AS "DEPOSITO_CODIGO", d."NOME" AS "DEPOSITO_NOME", d."FGACTIVE" AS "DEPOSITO_ATIVO"
    FROM "WMS_ENDERECO" e
    JOIN "WMS_DEPOSITO" d
      ON d."CD_DEPOSITO" = e."CD_DEPOSITO" AND d."TENANT_ID" = e."TENANT_ID"
`;
}

/** Quantidade e lote no endereço virariam outro saldo. O contrato recusa os dois. */
function recusarCampoDeSaldo(body) {
  if (!body || typeof body !== 'object') return null;
  const chaves = ['qtd', 'QTD', 'quantidade', 'QUANTIDADE', 'lote', 'LOTE', 'qtdConvertida'];
  for (const k of chaves) {
    if (body[k] != null && String(body[k]).trim() !== '') {
      return 'Endereço informativo não grava quantidade nem lote.';
    }
  }
  return null;
}

function rotuloEndereco(row) {
  const deposito = texto(row.DEPOSITO_CODIGO, 32);
  const codigo = texto(row.CODIGO, 40);
  const partes = [row.SETOR, row.RUA, row.MODULO, row.NIVEL, row.POSICAO]
    .map((p) => texto(p, 40))
    .filter(Boolean);
  const local = partes.length ? ' (' + partes.join(' / ') + ')' : '';
  const base = [deposito, codigo].filter(Boolean).join(' / ');
  const inativo = row.FGACTIVE === 'N' || row.DEPOSITO_ATIVO === 'N' ? ' (inativo)' : '';
  return (base || codigo) + local + inativo;
}

function mapDeposito(row) {
  return {
    CD_DEPOSITO: Number(row.CD_DEPOSITO),
    CODIGO: row.CODIGO,
    NOME: row.NOME,
    FGACTIVE: row.FGACTIVE,
    OBSERVACAO: row.OBSERVACAO || '',
  };
}

function situacaoExibida(row) {
  const sit = String(row.SITUACAO || 'LIVRE').trim().toUpperCase();
  const qtd = row.QTD_OCUPADA != null && row.QTD_OCUPADA !== '' ? Number(row.QTD_OCUPADA) : 0;
  if (sit === 'BLOQUEADO' || sit === 'INVENTARIO') return sit;
  if (qtd > 0) return 'OCUPADO';
  if (sit === 'OCUPADO') return 'LIVRE';
  return sit || 'LIVRE';
}

function mapEndereco(row) {
  return {
    CD_ENDERECO: Number(row.CD_ENDERECO),
    CD_DEPOSITO: Number(row.CD_DEPOSITO),
    DEPOSITO_CODIGO: row.DEPOSITO_CODIGO || '',
    DEPOSITO_NOME: row.DEPOSITO_NOME || '',
    CODIGO: row.CODIGO,
    SETOR: row.SETOR || '',
    RUA: row.RUA || '',
    MODULO: row.MODULO || '',
    NIVEL: row.NIVEL || '',
    POSICAO: row.POSICAO || '',
    FGACTIVE: row.FGACTIVE,
    OBSERVACAO: row.OBSERVACAO || '',
    TP_ENDERECO: row.TP_ENDERECO || '',
    SITUACAO: situacaoExibida(row),
    QTD_CAPACIDADE: row.QTD_CAPACIDADE != null && row.QTD_CAPACIDADE !== '' ? Number(row.QTD_CAPACIDADE) : null,
    PESO_MAX_KG: row.PESO_MAX_KG != null && row.PESO_MAX_KG !== '' ? Number(row.PESO_MAX_KG) : null,
    VOLUME_MAX_M3: row.VOLUME_MAX_M3 != null && row.VOLUME_MAX_M3 !== '' ? Number(row.VOLUME_MAX_M3) : null,
    FG_MONOPRODUTO: row.FG_MONOPRODUTO === 'S' || row.FG_MONOPRODUTO === 'N' ? row.FG_MONOPRODUTO : '',
    FG_MONOLOTE: row.FG_MONOLOTE === 'S' || row.FG_MONOLOTE === 'N' ? row.FG_MONOLOTE : '',
    CODIGO_BARRAS: row.CODIGO_BARRAS || '',
    LADO: row.LADO || '',
    COORD_X: row.COORD_X != null && row.COORD_X !== '' ? Number(row.COORD_X) : null,
    COORD_Y: row.COORD_Y != null && row.COORD_Y !== '' ? Number(row.COORD_Y) : null,
    COORD_Z: row.COORD_Z != null && row.COORD_Z !== '' ? Number(row.COORD_Z) : null,
    LARGURA_M: row.LARGURA_M != null && row.LARGURA_M !== '' ? Number(row.LARGURA_M) : null,
    PROFUNDIDADE_M: row.PROFUNDIDADE_M != null && row.PROFUNDIDADE_M !== '' ? Number(row.PROFUNDIDADE_M) : null,
    ALTURA_M: row.ALTURA_M != null && row.ALTURA_M !== '' ? Number(row.ALTURA_M) : null,
    ALTURA_NIVEL_M: row.ALTURA_NIVEL_M != null && row.ALTURA_NIVEL_M !== '' ? Number(row.ALTURA_NIVEL_M) : null,
    LARGURA_CORREDOR_M: row.LARGURA_CORREDOR_M != null && row.LARGURA_CORREDOR_M !== '' ? Number(row.LARGURA_CORREDOR_M) : null,
    ROTACAO_Y: row.ROTACAO_Y != null && row.ROTACAO_Y !== '' ? Number(row.ROTACAO_Y) : null,
    COR_SITUACAO: row.COR_SITUACAO || '',
    FG_CAMINHAVEL: row.FG_CAMINHAVEL === 'S' || row.FG_CAMINHAVEL === 'N' ? row.FG_CAMINHAVEL : '',
    FG_COLISAO: row.FG_COLISAO === 'S' || row.FG_COLISAO === 'N' ? row.FG_COLISAO : '',
    QTD_OCUPADA: row.QTD_OCUPADA != null && row.QTD_OCUPADA !== '' ? Number(row.QTD_OCUPADA) : null,
    ROTULO: rotuloEndereco(row),
  };
}

function duplicado(e) {
  return e && e.code === '23505';
}

async function listarDepositos(tenantId, filtros) {
  const f = filtros || {};
  const params = [tenantId];
  let sql = `
    SELECT d."CD_DEPOSITO", d."CODIGO", d."NOME", d."FGACTIVE", d."OBSERVACAO"
      FROM "WMS_DEPOSITO" d
     WHERE d."TENANT_ID" = $1`;
  if (f.fgActive === 'S' || f.fgActive === 'N') {
    params.push(f.fgActive);
    sql += ` AND d."FGACTIVE" = $${params.length}`;
  }
  const codigo = texto(f.codigo, 32);
  if (codigo) {
    params.push('%' + codigo.toLowerCase() + '%');
    sql += ` AND LOWER(d."CODIGO") LIKE $${params.length}`;
  }
  const cdDono = inteiro(f.cdDono);
  if (cdDono != null) {
    params.push(cdDono);
    sql += ` AND EXISTS (
      SELECT 1
        FROM "WMS_ENDERECO" e
        JOIN "WMS_PRODUTO_ENDERECO" v
          ON v."CD_ENDERECO" = e."CD_ENDERECO" AND v."TENANT_ID" = e."TENANT_ID"
        JOIN "WMS_PRODUTO_DONO" p
          ON p."CD_PRODUTO" = v."CD_PRODUTO" AND p."TENANT_ID" = v."TENANT_ID"
       WHERE e."CD_DEPOSITO" = d."CD_DEPOSITO"
         AND e."TENANT_ID" = d."TENANT_ID"
         AND p."CD_DONO" = $${params.length}::integer
    )`;
  }
  sql += ` ORDER BY d."CODIGO" LIMIT 500`;
  const r = await pool.query(sql, params);
  return (r.rows || []).map(mapDeposito);
}

async function salvarDeposito(tenantId, sgUser, body, cdDeposito) {
  const recusa = recusarCampoDeSaldo(body);
  if (recusa) return { err: recusa, status: 400 };
  const codigo = texto(body && (body.CODIGO || body.codigo), 32);
  const nome = texto(body && (body.NOME || body.nome), 160);
  if (!codigo || !nome) return { err: 'Informe código e nome do depósito.', status: 400 };
  const ativo = fg(body.FGACTIVE ?? body.fgActive, 'S');
  const obs = texto(body.OBSERVACAO || body.observacao, 255);
  try {
    if (cdDeposito == null) {
      const r = await pool.query(
        `INSERT INTO "WMS_DEPOSITO"
           ("TENANT_ID", "CODIGO", "NOME", "FGACTIVE", "OBSERVACAO", "SG_USER")
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING "CD_DEPOSITO", "CODIGO", "NOME", "FGACTIVE", "OBSERVACAO"`,
        [tenantId, codigo, nome, ativo, obs || null, sgUser || null]
      );
      return { ok: mapDeposito(r.rows[0]) };
    }
    const r = await pool.query(
      `UPDATE "WMS_DEPOSITO"
          SET "CODIGO" = $3, "NOME" = $4, "FGACTIVE" = $5, "OBSERVACAO" = $6,
              "DH_MAINTENANCE" = CURRENT_TIMESTAMP, "SG_USER" = $7
        WHERE "CD_DEPOSITO" = $1::integer AND "TENANT_ID" = $2
        RETURNING "CD_DEPOSITO", "CODIGO", "NOME", "FGACTIVE", "OBSERVACAO"`,
      [cdDeposito, tenantId, codigo, nome, ativo, obs || null, sgUser || null]
    );
    if (!r.rows.length) return { err: 'Depósito não encontrado.', status: 404 };
    return { ok: mapDeposito(r.rows[0]) };
  } catch (e) {
    if (duplicado(e)) return { err: 'Já existe depósito com este código.', status: 409 };
    throw e;
  }
}

async function excluirDeposito(tenantId, cdDeposito) {
  const dep = await depositoDoTenant(tenantId, cdDeposito);
  if (!dep) return { err: 'Depósito não encontrado.', status: 404 };
  const n = await pool.query(
    `SELECT COUNT(*)::int AS c FROM "WMS_ENDERECO"
      WHERE "TENANT_ID" = $1 AND "CD_DEPOSITO" = $2::integer`,
    [tenantId, cdDeposito]
  );
  if ((Number(n.rows[0] && n.rows[0].c) || 0) > 0) {
    return {
      err: 'Depósito possui endereço. Mude ou exclua esses endereços antes de apagar o depósito.',
      status: 409,
    };
  }
  const r = await pool.query(
    `DELETE FROM "WMS_DEPOSITO"
      WHERE "CD_DEPOSITO" = $1::integer AND "TENANT_ID" = $2
      RETURNING "CD_DEPOSITO"`,
    [cdDeposito, tenantId]
  );
  if (!r.rows.length) return { err: 'Depósito não encontrado.', status: 404 };
  return { ok: { CD_DEPOSITO: cdDeposito, excluido: true } };
}

async function obterEndereco(tenantId, cdEndereco) {
  const r = await pool.query(
    (await sqlSelectEndereco()) + ` WHERE e."TENANT_ID" = $1 AND e."CD_ENDERECO" = $2::integer`,
    [tenantId, cdEndereco]
  );
  return r.rows[0] ? mapEndereco(r.rows[0]) : null;
}

async function listarEnderecos(tenantId, filtros) {
  const f = filtros || {};
  const params = [tenantId];
  let sql = (await sqlSelectEndereco()) + ` WHERE e."TENANT_ID" = $1`;
  const cdDeposito = inteiro(f.cdDeposito);
  if (cdDeposito != null) {
    params.push(cdDeposito);
    sql += ` AND e."CD_DEPOSITO" = $${params.length}::integer`;
  }
  if (f.fgActive === 'S' || f.fgActive === 'N') {
    params.push(f.fgActive);
    sql += ` AND e."FGACTIVE" = $${params.length}`;
  }
  const codigo = texto(f.codigo, 40);
  if (codigo) {
    params.push('%' + codigo.toLowerCase() + '%');
    sql += ` AND LOWER(e."CODIGO") LIKE $${params.length}`;
  }
  const setor = texto(f.setor, 40);
  const rua = texto(f.rua, 40);
  const modulo = texto(f.modulo, 40);
  const nivel = texto(f.nivel, 20);
  const produtoTxt = texto(f.produto, 128);
  const lote = texto(f.lote, 60);
  if (setor) {
    params.push(setor);
    sql += ` AND LOWER(TRIM(COALESCE(e."SETOR", ''))) = LOWER($${params.length})`;
  }
  if (rua) {
    params.push(rua);
    sql += ` AND LOWER(TRIM(COALESCE(e."RUA", ''))) = LOWER($${params.length})`;
  }
  if (modulo) {
    params.push(modulo);
    sql += ` AND LOWER(TRIM(COALESCE(e."MODULO", ''))) = LOWER($${params.length})`;
  }
  if (nivel) {
    params.push(nivel);
    sql += ` AND LOWER(TRIM(COALESCE(e."NIVEL", ''))) = LOWER($${params.length})`;
  }
  const cdProduto = inteiro(f.cdProduto);
  const cdDono = inteiro(f.cdDono);
  const querMercadoria = cdProduto != null || cdDono != null || !!produtoTxt || !!lote;
  const rec = querMercadoria ? await recursosEndereco() : null;
  if (querMercadoria) {
    const partes = [];
    if (!lote) {
      let v = `EXISTS (
        SELECT 1 FROM "WMS_PRODUTO_ENDERECO" v
        JOIN "WMS_PRODUTO_DONO" p
          ON p."CD_PRODUTO" = v."CD_PRODUTO" AND p."TENANT_ID" = v."TENANT_ID"
        WHERE v."CD_ENDERECO" = e."CD_ENDERECO" AND v."TENANT_ID" = e."TENANT_ID"`;
      if (cdProduto != null) {
        params.push(cdProduto);
        v += ` AND v."CD_PRODUTO" = $${params.length}::integer`;
      }
      if (cdDono != null) {
        params.push(cdDono);
        v += ` AND p."CD_DONO" = $${params.length}::integer`;
      }
      if (produtoTxt) {
        params.push('%' + produtoTxt.toLowerCase() + '%');
        v += ` AND (LOWER(p."CODIGO") LIKE $${params.length} OR LOWER(COALESCE(p."NOME", '')) LIKE $${params.length})`;
      }
      v += ')';
      partes.push(v);
    }
    if (rec && rec.ocupacao) {
      let o = `EXISTS (
        SELECT 1 FROM "WMS_OCUPACAO_ENDERECO" o
        JOIN "WMS_PRODUTO_DONO" p
          ON p."CD_PRODUTO" = o."CD_PRODUTO" AND p."TENANT_ID" = o."TENANT_ID"
        WHERE o."CD_ENDERECO" = e."CD_ENDERECO" AND o."TENANT_ID" = e."TENANT_ID" AND o."QTD" > 0`;
      if (cdProduto != null) {
        params.push(cdProduto);
        o += ` AND o."CD_PRODUTO" = $${params.length}::integer`;
      }
      if (cdDono != null) {
        params.push(cdDono);
        o += ` AND o."CD_DONO" = $${params.length}::integer`;
      }
      if (produtoTxt) {
        params.push('%' + produtoTxt.toLowerCase() + '%');
        o += ` AND (LOWER(p."CODIGO") LIKE $${params.length} OR LOWER(COALESCE(p."NOME", '')) LIKE $${params.length})`;
      }
      if (lote) {
        params.push('%' + lote.toLowerCase() + '%');
        o += ` AND LOWER(COALESCE(o."LOTE", '')) LIKE $${params.length}`;
      }
      o += ')';
      partes.push(o);
    }
    if (partes.length) sql += ` AND (${partes.join(' OR ')})`;
  }
  sql += ` ORDER BY d."CODIGO", e."CODIGO" LIMIT 5000`;
  const r = await pool.query(sql, params);
  const linhas = (r.rows || []).map(mapEndereco);
  if (!querMercadoria || !rec || !rec.ocupacao || !linhas.length) return linhas;
  const achados = await detalharOcupacao(tenantId, linhas.map((item) => item.CD_ENDERECO), {
    cdProduto, cdDono, produtoTxt, lote,
  });
  return linhas.map((item) => {
    const lista = achados.get(item.CD_ENDERECO) || [];
    return {
      ...item,
      DESTAQUE: true,
      ENCONTRADO: lista.length
        ? lista.map((p) => p.texto).join(' | ')
        : 'Vínculo do produto, sem quantidade nesta posição.',
    };
  });
}

async function detalharOcupacao(tenantId, ids, f) {
  const params = [tenantId, ids];
  let extra = '';
  if (f.cdProduto != null) {
    params.push(f.cdProduto);
    extra += ` AND o."CD_PRODUTO" = $${params.length}::integer`;
  }
  if (f.cdDono != null) {
    params.push(f.cdDono);
    extra += ` AND o."CD_DONO" = $${params.length}::integer`;
  }
  if (f.produtoTxt) {
    params.push('%' + f.produtoTxt.toLowerCase() + '%');
    extra += ` AND (LOWER(p."CODIGO") LIKE $${params.length} OR LOWER(COALESCE(p."NOME", '')) LIKE $${params.length})`;
  }
  if (f.lote) {
    params.push('%' + f.lote.toLowerCase() + '%');
    extra += ` AND LOWER(COALESCE(o."LOTE", '')) LIKE $${params.length}`;
  }
  const r = await pool.query(
    `SELECT o."CD_ENDERECO", p."CODIGO", p."NOME",
            COALESCE(o."LOTE", '') AS "LOTE",
            SUM(o."QTD") AS "QTD",
            COALESCE(dn."CODIGO", '') AS "DONO_COD",
            COALESCE(dn."NOME", '') AS "DONO_NOME"
       FROM "WMS_OCUPACAO_ENDERECO" o
       JOIN "WMS_PRODUTO_DONO" p
         ON p."CD_PRODUTO" = o."CD_PRODUTO" AND p."TENANT_ID" = o."TENANT_ID"
       LEFT JOIN "WMS_DONO_ESTOQUE" dn
         ON dn."CD_DONO" = o."CD_DONO" AND dn."TENANT_ID" = o."TENANT_ID"
      WHERE o."TENANT_ID" = $1
        AND o."CD_ENDERECO" = ANY($2::int[])
        AND o."QTD" > 0
        ${extra}
      GROUP BY o."CD_ENDERECO", p."CODIGO", p."NOME", o."LOTE", dn."CODIGO", dn."NOME"
      ORDER BY p."CODIGO", o."LOTE"`,
    params
  );
  const map = new Map();
  (r.rows || []).forEach((row) => {
    const id = Number(row.CD_ENDERECO);
    const lista = map.get(id) || [];
    const qtd = Number(row.QTD);
    const dono = [row.DONO_COD, row.DONO_NOME].filter(Boolean).join(' — ');
    lista.push({
      texto: (row.CODIGO || '') + (row.NOME ? ' · ' + row.NOME : '')
        + ' · lote ' + (row.LOTE || 'UNICO')
        + ' · qtd ' + (Number.isFinite(qtd) ? String(qtd) : '0')
        + (dono ? ' · ' + dono : ''),
    });
    map.set(id, lista);
  });
  return map;
}

async function listarLocaisEndereco(tenantId, cdDeposito) {
  const params = [tenantId];
  let sql = `
    SELECT e."CD_DEPOSITO" AS cd_deposito,
           COALESCE(e."SETOR", '') AS setor,
           COALESCE(e."RUA", '') AS rua,
           COALESCE(e."MODULO", '') AS modulo,
           COALESCE(e."NIVEL", '') AS nivel
      FROM "WMS_ENDERECO" e
     WHERE e."TENANT_ID" = $1
       AND e."FGACTIVE" = 'S'`;
  const id = inteiro(cdDeposito);
  if (id != null) {
    params.push(id);
    sql += ` AND e."CD_DEPOSITO" = $${params.length}::integer`;
  }
  sql += ` GROUP BY 1, 2, 3, 4, 5 ORDER BY 2, 3, 4, 5`;
  const r = await pool.query(sql, params);
  return (r.rows || []).map((row) => ({
    CD_DEPOSITO: Number(row.cd_deposito),
    setor: row.setor || '',
    rua: row.rua || '',
    modulo: row.modulo || '',
    nivel: row.nivel || '',
  }));
}

async function depositoDoTenant(tenantId, cdDeposito) {
  const r = await pool.query(
    `SELECT "CD_DEPOSITO", "FGACTIVE" FROM "WMS_DEPOSITO"
      WHERE "CD_DEPOSITO" = $1::integer AND "TENANT_ID" = $2`,
    [cdDeposito, tenantId]
  );
  return r.rows[0] || null;
}

async function salvarEndereco(tenantId, sgUser, body, cdEndereco) {
  const recusa = recusarCampoDeSaldo(body);
  if (recusa) return { err: recusa, status: 400 };
  const cdDeposito = inteiro(body && (body.CD_DEPOSITO || body.cdDeposito));
  const codigo = texto(body && (body.CODIGO || body.codigo), 40);
  if (cdDeposito == null || !codigo) {
    return { err: 'Informe o depósito e o código do endereço.', status: 400 };
  }
  const dep = await depositoDoTenant(tenantId, cdDeposito);
  if (!dep) return { err: 'Depósito não encontrado neste tenant.', status: 404 };
  if (cdEndereco == null && dep.FGACTIVE === 'N') {
    return { err: 'Depósito inativo não recebe endereço novo.', status: 409 };
  }
  const ativo = fg(body.FGACTIVE ?? body.fgActive, 'S');
  const vals = [
    texto(body.SETOR || body.setor, 40) || null,
    texto(body.RUA || body.rua, 40) || null,
    texto(body.MODULO || body.modulo, 40) || null,
    texto(body.NIVEL || body.nivel, 20) || null,
    texto(body.POSICAO || body.posicao, 20) || null,
    texto(body.OBSERVACAO || body.observacao, 255) || null,
  ];
  const rec = await recursosEndereco();
  const informarAtributos = atributosInformados(body);
  let atr = null;
  if (informarAtributos) {
    if (!rec.colunas) {
      return {
        err: 'Tipo e capacidade do endereço ainda não estão neste banco. Execute backend/scripts/adicionar_wms_ocupacao_endereco_postgres.sql.',
        status: 503,
      };
    }
    atr = lerAtributosEndereco(body);
    if (atr.err) return atr;
    atr = atr.ok;
  }
  try {
    if (cdEndereco == null) {
      const r = atr
        ? await pool.query(
          `INSERT INTO "WMS_ENDERECO"
             ("TENANT_ID", "CD_DEPOSITO", "CODIGO", "SETOR", "RUA", "MODULO", "NIVEL", "POSICAO",
              "FGACTIVE", "OBSERVACAO", "SG_USER",
              "TP_ENDERECO", "SITUACAO", "QTD_CAPACIDADE", "PESO_MAX_KG", "VOLUME_MAX_M3",
              "FG_MONOPRODUTO", "FG_MONOLOTE", "CODIGO_BARRAS")
           VALUES ($1, $2::integer, $3, $4, $5, $6, $7, $8, $9, $10, $11,
                   $12, $13, $14::numeric, $15::numeric, $16::numeric, $17, $18, $19)
           RETURNING "CD_ENDERECO"`,
          [tenantId, cdDeposito, codigo, vals[0], vals[1], vals[2], vals[3], vals[4], ativo, vals[5], sgUser || null,
            atr.tp, atr.sit, atr.cap, atr.peso, atr.vol, atr.monoP, atr.monoL, atr.barra]
        )
        : await pool.query(
          `INSERT INTO "WMS_ENDERECO"
             ("TENANT_ID", "CD_DEPOSITO", "CODIGO", "SETOR", "RUA", "MODULO", "NIVEL", "POSICAO",
              "FGACTIVE", "OBSERVACAO", "SG_USER")
           VALUES ($1, $2::integer, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING "CD_ENDERECO"`,
          [tenantId, cdDeposito, codigo, vals[0], vals[1], vals[2], vals[3], vals[4], ativo, vals[5], sgUser || null]
        );
      return { ok: await obterEndereco(tenantId, Number(r.rows[0].CD_ENDERECO)) };
    }
    const r = atr
      ? await pool.query(
        `UPDATE "WMS_ENDERECO"
            SET "CD_DEPOSITO" = $3::integer, "CODIGO" = $4, "SETOR" = $5, "RUA" = $6,
                "MODULO" = $7, "NIVEL" = $8, "POSICAO" = $9, "FGACTIVE" = $10, "OBSERVACAO" = $11,
                "TP_ENDERECO" = $13, "SITUACAO" = $14, "QTD_CAPACIDADE" = $15::numeric,
                "PESO_MAX_KG" = $16::numeric, "VOLUME_MAX_M3" = $17::numeric,
                "FG_MONOPRODUTO" = $18, "FG_MONOLOTE" = $19, "CODIGO_BARRAS" = $20,
                "DH_MAINTENANCE" = CURRENT_TIMESTAMP, "SG_USER" = $12
          WHERE "CD_ENDERECO" = $1::integer AND "TENANT_ID" = $2
          RETURNING "CD_ENDERECO"`,
        [cdEndereco, tenantId, cdDeposito, codigo, vals[0], vals[1], vals[2], vals[3], vals[4], ativo, vals[5], sgUser || null,
          atr.tp, atr.sit, atr.cap, atr.peso, atr.vol, atr.monoP, atr.monoL, atr.barra]
      )
      : await pool.query(
        `UPDATE "WMS_ENDERECO"
            SET "CD_DEPOSITO" = $3::integer, "CODIGO" = $4, "SETOR" = $5, "RUA" = $6,
                "MODULO" = $7, "NIVEL" = $8, "POSICAO" = $9, "FGACTIVE" = $10, "OBSERVACAO" = $11,
                "DH_MAINTENANCE" = CURRENT_TIMESTAMP, "SG_USER" = $12
          WHERE "CD_ENDERECO" = $1::integer AND "TENANT_ID" = $2
          RETURNING "CD_ENDERECO"`,
        [cdEndereco, tenantId, cdDeposito, codigo, vals[0], vals[1], vals[2], vals[3], vals[4], ativo, vals[5], sgUser || null]
      );
    if (!r.rows.length) return { err: 'Endereço não encontrado.', status: 404 };
    return { ok: await obterEndereco(tenantId, cdEndereco) };
  } catch (e) {
    if (duplicado(e)) return { err: 'Já existe endereço com este código neste depósito.', status: 409 };
    throw e;
  }
}

async function excluirEndereco(tenantId, cdEndereco) {
  const rec = await recursosEndereco();
  if (rec.ocupacao) {
    const ocupada = await pool.query(
      `SELECT 1 FROM "WMS_OCUPACAO_ENDERECO"
        WHERE "TENANT_ID" = $1 AND "CD_ENDERECO" = $2::integer
        LIMIT 1`,
      [tenantId, cdEndereco]
    );
    if (ocupada.rows.length) {
      return {
        err: 'Endereço possui ocupação. Retire a quantidade antes de excluir.',
        status: 409,
      };
    }
  }
  const n = await pool.query(
    `SELECT COUNT(*)::int AS c FROM "WMS_PRODUTO_ENDERECO"
      WHERE "TENANT_ID" = $1 AND "CD_ENDERECO" = $2::integer`,
    [tenantId, cdEndereco]
  );
  if ((Number(n.rows[0] && n.rows[0].c) || 0) > 0) {
    return {
      err: 'Endereço possui produto associado. Inative o endereço em vez de excluir.',
      status: 409,
    };
  }
  const r = await pool.query(
    `DELETE FROM "WMS_ENDERECO"
      WHERE "CD_ENDERECO" = $1::integer AND "TENANT_ID" = $2
      RETURNING "CD_ENDERECO"`,
    [cdEndereco, tenantId]
  );
  if (!r.rows.length) return { err: 'Endereço não encontrado.', status: 404 };
  return { ok: { CD_ENDERECO: cdEndereco, excluido: true } };
}

async function produtoDoTenant(tenantId, cdProduto) {
  const r = await pool.query(
    `SELECT "CD_PRODUTO", "CD_DONO", "CODIGO", "NOME"
       FROM "WMS_PRODUTO_DONO"
      WHERE "CD_PRODUTO" = $1::integer AND "TENANT_ID" = $2`,
    [cdProduto, tenantId]
  );
  return r.rows[0] || null;
}

async function produtoPorCodigo(tenantId, cdDono, codigo) {
  const r = await pool.query(
    `SELECT "CD_PRODUTO", "CD_DONO", "CODIGO", "NOME"
       FROM "WMS_PRODUTO_DONO"
      WHERE "TENANT_ID" = $1 AND "CD_DONO" = $2::integer
        AND LOWER(TRIM("CODIGO")) = LOWER(TRIM($3))`,
    [tenantId, cdDono, codigo]
  );
  return r.rows || [];
}

async function associarProduto(tenantId, sgUser, cdEndereco, body) {
  const recusa = recusarCampoDeSaldo(body);
  if (recusa) return { err: recusa, status: 400 };
  const end = await pool.query(
    `SELECT e."CD_ENDERECO", e."FGACTIVE", d."FGACTIVE" AS "DEPOSITO_ATIVO"
       FROM "WMS_ENDERECO" e
       JOIN "WMS_DEPOSITO" d
         ON d."CD_DEPOSITO" = e."CD_DEPOSITO" AND d."TENANT_ID" = e."TENANT_ID"
      WHERE e."CD_ENDERECO" = $1::integer AND e."TENANT_ID" = $2`,
    [cdEndereco, tenantId]
  );
  if (!end.rows.length) return { err: 'Endereço não encontrado.', status: 404 };
  if (end.rows[0].FGACTIVE === 'N' || end.rows[0].DEPOSITO_ATIVO === 'N') {
    return { err: 'Endereço inativo não recebe associação nova.', status: 409 };
  }
  let cdProduto = inteiro(body && (body.CD_PRODUTO || body.cdProduto));
  const cdDono = inteiro(body && (body.CD_DONO || body.cdDono));
  const codigo = texto(body && (body.CODIGO || body.codigo), 128);
  if (cdProduto == null && codigo && cdDono != null) {
    const achados = await produtoPorCodigo(tenantId, cdDono, codigo);
    if (!achados.length) return { err: 'Produto não encontrado neste dono.', status: 404 };
    if (achados.length > 1) return { err: 'Há mais de um produto com este código neste dono.', status: 409 };
    cdProduto = Number(achados[0].CD_PRODUTO);
  }
  if (cdProduto == null) return { err: 'Informe o produto.', status: 400 };
  const prod = await produtoDoTenant(tenantId, cdProduto);
  if (!prod) return { err: 'Produto não encontrado neste tenant.', status: 404 };
  if (cdDono != null && Number(prod.CD_DONO) !== cdDono) {
    return { err: 'O produto não pertence a este dono.', status: 400 };
  }
  try {
    await pool.query(
      `INSERT INTO "WMS_PRODUTO_ENDERECO"
         ("TENANT_ID", "CD_ENDERECO", "CD_PRODUTO", "SG_USER")
       VALUES ($1, $2::integer, $3::integer, $4)`,
      [tenantId, cdEndereco, cdProduto, sgUser || null]
    );
  } catch (e) {
    if (duplicado(e)) return { err: 'Este produto já está neste endereço.', status: 409 };
    throw e;
  }
  return {
    ok: {
      CD_ENDERECO: cdEndereco,
      CD_PRODUTO: cdProduto,
      CD_DONO: Number(prod.CD_DONO),
      CODIGO: prod.CODIGO,
      NOME: prod.NOME,
    },
  };
}

async function desassociarProduto(tenantId, cdEndereco, cdProduto) {
  const r = await pool.query(
    `DELETE FROM "WMS_PRODUTO_ENDERECO"
      WHERE "TENANT_ID" = $1 AND "CD_ENDERECO" = $2::integer AND "CD_PRODUTO" = $3::integer
      RETURNING "CD_PRODUTO"`,
    [tenantId, cdEndereco, cdProduto]
  );
  if (!r.rows.length) return { err: 'Associação não encontrada.', status: 404 };
  return { ok: { CD_ENDERECO: cdEndereco, CD_PRODUTO: cdProduto, removido: true } };
}

async function listarProdutosDoEndereco(tenantId, cdEndereco, cdDonoOpt) {
  const params = [tenantId, cdEndereco];
  let sql = `
    SELECT p."CD_PRODUTO", p."CD_DONO", p."CODIGO", p."NOME", d."NOME" AS "NM_DONO"
      FROM "WMS_PRODUTO_ENDERECO" v
      JOIN "WMS_PRODUTO_DONO" p
        ON p."CD_PRODUTO" = v."CD_PRODUTO" AND p."TENANT_ID" = v."TENANT_ID"
      LEFT JOIN "WMS_DONO_ESTOQUE" d
        ON d."CD_DONO" = p."CD_DONO" AND d."TENANT_ID" = p."TENANT_ID"
     WHERE v."TENANT_ID" = $1 AND v."CD_ENDERECO" = $2::integer`;
  const cdDono = inteiro(cdDonoOpt);
  if (cdDono != null) {
    params.push(cdDono);
    sql += ` AND p."CD_DONO" = $${params.length}::integer`;
  }
  sql += ` ORDER BY p."CD_DONO", p."CODIGO"`;
  const existe = await pool.query(
    `SELECT 1 FROM "WMS_ENDERECO" WHERE "CD_ENDERECO" = $1::integer AND "TENANT_ID" = $2`,
    [cdEndereco, tenantId]
  );
  if (!existe.rows.length) return { err: 'Endereço não encontrado.', status: 404 };
  const r = await pool.query(sql, params);
  return {
    ok: (r.rows || []).map((row) => ({
      CD_PRODUTO: Number(row.CD_PRODUTO),
      CD_DONO: Number(row.CD_DONO),
      NM_DONO: row.NM_DONO || '',
      CODIGO: row.CODIGO,
      NOME: row.NOME,
    })),
  };
}

async function listarEnderecosDoProduto(tenantId, cdProduto) {
  const prod = await produtoDoTenant(tenantId, cdProduto);
  if (!prod) return { err: 'Produto não encontrado neste tenant.', status: 404 };
  const r = await pool.query(
    (await sqlSelectEndereco()) + `
      JOIN "WMS_PRODUTO_ENDERECO" v
        ON v."CD_ENDERECO" = e."CD_ENDERECO" AND v."TENANT_ID" = e."TENANT_ID"
     WHERE e."TENANT_ID" = $1 AND v."CD_PRODUTO" = $2::integer
     ORDER BY d."CODIGO", e."CODIGO"`,
    [tenantId, cdProduto]
  );
  return { ok: (r.rows || []).map(mapEndereco) };
}

function chaveSku(dono, produto) {
  return `${parseInt(dono, 10)}|${parseInt(produto, 10)}`;
}

async function mapaPorProduto(tenantId, cdDonoOpt) {
  const cdDono = inteiro(cdDonoOpt);
  const params = [tenantId];
  let sql = `
    SELECT p."CD_DONO", p."CD_PRODUTO",
           e."CODIGO", e."SETOR", e."RUA", e."MODULO", e."NIVEL", e."POSICAO", e."FGACTIVE",
           d."CODIGO" AS "DEPOSITO_CODIGO", d."FGACTIVE" AS "DEPOSITO_ATIVO"
      FROM "WMS_PRODUTO_ENDERECO" v
      JOIN "WMS_ENDERECO" e
        ON e."CD_ENDERECO" = v."CD_ENDERECO" AND e."TENANT_ID" = v."TENANT_ID"
      JOIN "WMS_DEPOSITO" d
        ON d."CD_DEPOSITO" = e."CD_DEPOSITO" AND d."TENANT_ID" = e."TENANT_ID"
      JOIN "WMS_PRODUTO_DONO" p
        ON p."CD_PRODUTO" = v."CD_PRODUTO" AND p."TENANT_ID" = v."TENANT_ID"
     WHERE v."TENANT_ID" = $1`;
  if (cdDono != null) {
    params.push(cdDono);
    sql += ` AND p."CD_DONO" = $${params.length}::integer`;
  }
  sql += ` ORDER BY p."CD_DONO", p."CD_PRODUTO", d."CODIGO", e."CODIGO"`;
  const r = await pool.query(sql, params);
  const map = new Map();
  for (const row of r.rows || []) {
    const k = chaveSku(row.CD_DONO, row.CD_PRODUTO);
    const lista = map.get(k) || [];
    lista.push(rotuloEndereco(row));
    map.set(k, lista);
  }
  return map;
}

async function mapaEnderecos(tenantId, cdDonoOpt) {
  const map = await mapaPorProduto(tenantId, cdDonoOpt);
  const linhas = [];
  for (const [k, lista] of map) {
    const [dono, produto] = k.split('|');
    linhas.push({
      CD_DONO: Number(dono),
      CD_PRODUTO: Number(produto),
      ENDERECOS: lista.join('; '),
    });
  }
  return linhas;
}

/**
 * Acrescenta o texto do endereço nas linhas já calculadas.
 * Se a tabela ainda não existe, devolve a posição como estava.
 */
async function anexarEnderecosNaPosicao(tenantId, cdDonoOpt, linhas) {
  const base = linhas || [];
  if (!base.length) return base;
  let map;
  try {
    map = await mapaPorProduto(tenantId, cdDonoOpt);
  } catch (e) {
    if (schemaMissing(e)) return base;
    throw e;
  }
  return base.map((r) => {
    const lista = map.get(chaveSku(r.CD_DONO, r.CD_PRODUTO)) || [];
    return { ...r, ENDERECOS: lista.join('; ') };
  });
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

const FOLGA_ENTRE_AREAS_M = 4;

async function deslocamentoDaArea(client, tenantId, cdDeposito, setor) {
  const proprio = await client.query(
    `SELECT MIN("COORD_X") AS minx
       FROM "WMS_ENDERECO"
      WHERE "TENANT_ID" = $1
        AND "CD_DEPOSITO" = $2::integer
        AND UPPER(TRIM(COALESCE("SETOR", ''))) = $3
        AND "COORD_X" IS NOT NULL`,
    [tenantId, cdDeposito, setor]
  );
  if (proprio.rows[0] && proprio.rows[0].minx != null && proprio.rows[0].minx !== '') {
    return round3(Number(proprio.rows[0].minx));
  }
  const outros = await client.query(
    `SELECT MAX("COORD_X" + COALESCE("LARGURA_M", 1.2) / 2) AS borda
       FROM "WMS_ENDERECO"
      WHERE "TENANT_ID" = $1
        AND "CD_DEPOSITO" = $2::integer
        AND UPPER(TRIM(COALESCE("SETOR", ''))) <> $3
        AND "COORD_X" IS NOT NULL`,
    [tenantId, cdDeposito, setor]
  );
  if (!outros.rows[0] || outros.rows[0].borda == null || outros.rows[0].borda === '') return 0;
  return round3(Number(outros.rows[0].borda) + FOLGA_ENTRE_AREAS_M);
}

function comDeslocamento(linhas, dx) {
  if (!dx) return linhas;
  return linhas.map(function (linha) {
    const copia = Object.assign({}, linha);
    copia.COORD_X = round3(Number(linha.COORD_X) + dx);
    return copia;
  });
}

function numeroMedida(v, padrao) {
  if (v == null || String(v).trim() === '') return { ok: padrao };
  const n = Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return { err: true };
  return { ok: n };
}

function medidasDaGrade(body) {
  const b = body || {};
  const campos = [
    ['largura', b.LARGURA_M != null ? b.LARGURA_M : b.larguraM, 1.2, 'Largura'],
    ['profundidade', b.PROFUNDIDADE_M != null ? b.PROFUNDIDADE_M : b.profundidadeM, 1, 'Profundidade'],
    ['altura', b.ALTURA_M != null ? b.ALTURA_M : b.alturaM, 1.5, 'Altura'],
    ['alturaNivel', b.ALTURA_NIVEL_M != null ? b.ALTURA_NIVEL_M : b.alturaNivelM, 1.5, 'Altura do nível'],
    ['larguraCorredor', b.LARGURA_CORREDOR_M != null ? b.LARGURA_CORREDOR_M : b.larguraCorredorM, 2.8, 'Largura do corredor'],
    ['distanciaPredios', b.DISTANCIA_PREDIOS_M != null ? b.DISTANCIA_PREDIOS_M : b.distanciaPrediosM, 0.15, 'Distância entre prédios'],
    ['distanciaRuas', b.DISTANCIA_RUAS_M != null ? b.DISTANCIA_RUAS_M : b.distanciaRuasM, 2, 'Distância entre ruas'],
  ];
  const ok = {};
  for (let i = 0; i < campos.length; i += 1) {
    const n = numeroMedida(campos[i][1], campos[i][2]);
    if (n.err) return { err: campos[i][3] + ' inválida.', status: 400 };
    if (campos[i][0] !== 'distanciaPredios' && campos[i][0] !== 'distanciaRuas' && n.ok <= 0) {
      return { err: campos[i][3] + ' precisa ser maior que zero.', status: 400 };
    }
    ok[campos[i][0]] = n.ok;
  }
  return { ok: ok };
}

function corDaSituacao(situacao) {
  const s = String(situacao || 'LIVRE').trim().toUpperCase();
  if (s === 'OCUPADO') return 'azul';
  if (s === 'BLOQUEADO') return 'vermelho';
  if (s === 'INVENTARIO') return 'amarelo';
  return 'verde';
}

/**
 * X corre ao longo da rua, quase colado: índice do prédio naquele lado
 * vezes (largura + folga de 0,15 m). Par 01/02 em X 0, par 03/04 em X 1,35.
 * Z separa as ruas e, na mesma rua, põe o direito no positivo e o esquerdo
 * no negativo. O vão entre as faces é a largura do corredor (2,80 m).
 * Y sobe com o nível. Rotação 0 olha para o corredor no lado direito; 180 no esquerdo.
 */
function geometriaEndereco(linha, med) {
  const predio = parseInt(linha.MODULO, 10);
  const rua = parseInt(linha.RUA, 10);
  const nivel = parseInt(linha.NIVEL, 10);
  const indicePar = Math.floor((predio - 1) / 2);
  const direito = linha.LADO === 'Direito';
  const lateral = med.larguraCorredor / 2 + med.profundidade / 2;
  const passoRua = (2 * (med.larguraCorredor / 2 + med.profundidade)) + med.distanciaRuas;
  return {
    COORD_X: round3(indicePar * (med.largura + med.distanciaPredios)),
    COORD_Y: round3((nivel - 1) * med.alturaNivel),
    COORD_Z: round3((rua - 1) * passoRua + (direito ? lateral : -lateral)),
    ROTACAO_Y: direito ? 0 : 180,
    LARGURA_M: round3(med.largura),
    PROFUNDIDADE_M: round3(med.profundidade),
    ALTURA_M: round3(med.altura),
    ALTURA_NIVEL_M: round3(med.alturaNivel),
    LARGURA_CORREDOR_M: round3(med.larguraCorredor),
    DISTANCIA_PREDIOS_M: round3(med.distanciaPredios),
    DISTANCIA_RUAS_M: round3(med.distanciaRuas),
    COR_SITUACAO: corDaSituacao('LIVRE'),
    FG_CAMINHAVEL: 'N',
    FG_COLISAO: 'S',
  };
}

function siglaDoDeposito(codigo) {
  const bruto = texto(codigo, 32).toUpperCase();
  const parte = (bruto.split('-')[0] || '').replace(/[^A-Z0-9]/g, '');
  return parte || 'ATIV';
}

function parametrosGrade(body) {
  const b = body || {};
  const cdDeposito = inteiro(b.CD_DEPOSITO != null ? b.CD_DEPOSITO : b.cdDeposito);
  const setor = texto(b.SETOR || b.setor, 8).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const ruas = inteiro(b.RUAS != null ? b.RUAS : b.ruas);
  const predios = inteiro(b.PREDIOS != null ? b.PREDIOS : b.predios);
  const niveis = inteiro(b.NIVEIS != null ? b.NIVEIS : b.niveis);
  const posicoes = inteiro(b.POSICOES != null ? b.POSICOES : b.posicoes);
  if (cdDeposito == null) return { err: 'Informe o depósito.', status: 400 };
  if (!setor) return { err: 'Informe o setor ou área.', status: 400 };
  if (ruas == null || ruas < 1 || ruas > 99) return { err: 'A quantidade de ruas fica entre 1 e 99.', status: 400 };
  if (predios == null || predios < 1 || predios > 99) return { err: 'A quantidade de prédios por rua fica entre 1 e 99.', status: 400 };
  if (niveis == null || niveis < 1 || niveis > 30) return { err: 'A quantidade de níveis fica entre 1 e 30.', status: 400 };
  if (posicoes == null || posicoes < 1 || posicoes > 99) return { err: 'A quantidade de posições por nível fica entre 1 e 99.', status: 400 };
  const total = ruas * predios * niveis * posicoes;
  if (total > 5000) return { err: 'A grade passa de 5000 endereços. Reduza ruas, prédios, níveis ou posições.', status: 400 };
  return { ok: { cdDeposito, setor, ruas, predios, niveis, posicoes, total } };
}

/**
 * Grade física: rua 01..N, prédio 01..N com ímpar = lado direito e par = lado esquerdo,
 * nível 1..N de baixo para cima, posição 01..N.
 * Código: {SIGLA}-{SETOR}{RUA}-M{PRÉDIO}-N{NÍVEL}-P{POSIÇÃO}
 */
function montarGradeEnderecos(opts) {
  const o = opts || {};
  const sigla = texto(o.sigla, 16).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'ATIV';
  const setor = texto(o.setor, 8).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'A';
  const ruas = inteiro(o.ruas) || 0;
  const predios = inteiro(o.predios) || 0;
  const niveis = inteiro(o.niveis) || 0;
  const posicoes = inteiro(o.posicoes) || 0;
  const med = o.medidas || medidasDaGrade({}).ok;
  const linhas = [];
  for (let r = 1; r <= ruas; r += 1) {
    for (let p = 1; p <= predios; p += 1) {
      const lado = p % 2 === 1 ? 'Direito' : 'Esquerdo';
      for (let n = 1; n <= niveis; n += 1) {
        for (let pos = 1; pos <= posicoes; pos += 1) {
          const rua = pad2(r);
          const modulo = pad2(p);
          const nivel = String(n);
          const posicao = pad2(pos);
          const linha = {
            CODIGO: sigla + '-' + setor + rua + '-M' + modulo + '-N' + nivel + '-P' + posicao,
            SETOR: setor,
            RUA: rua,
            MODULO: modulo,
            NIVEL: nivel,
            POSICAO: posicao,
            LADO: lado,
          };
          linhas.push(Object.assign(linha, geometriaEndereco(linha, med)));
        }
      }
    }
  }
  return linhas;
}

function filtrarAmostra(linhas, filtro) {
  const f = filtro || {};
  const rua = texto(f.rua, 2);
  const lado = texto(f.lado, 10);
  return (linhas || []).filter(function (linha) {
    if (rua && linha.RUA !== pad2(parseInt(rua, 10) || rua)) return false;
    if (lado && linha.LADO.toLowerCase() !== lado.toLowerCase()) return false;
    return true;
  });
}

function resumoGrade(linhas, existentes, filtro) {
  const tem = existentes || new Set();
  let aCriar = 0;
  let jaExistentes = 0;
  const porRuaMap = new Map();
  (linhas || []).forEach(function (linha) {
    const rua = porRuaMap.get(linha.RUA) || { RUA: linha.RUA, total: 0, aCriar: 0, jaExistentes: 0 };
    rua.total += 1;
    const ja = tem.has(String(linha.CODIGO).toLowerCase());
    if (ja) {
      jaExistentes += 1;
      rua.jaExistentes += 1;
    } else {
      aCriar += 1;
      rua.aCriar += 1;
    }
    porRuaMap.set(linha.RUA, rua);
  });
  const amostraBase = filtrarAmostra(linhas, filtro).map(function (linha) {
    return {
      CODIGO: linha.CODIGO,
      RUA: linha.RUA,
      MODULO: linha.MODULO,
      NIVEL: linha.NIVEL,
      POSICAO: linha.POSICAO,
      LADO: linha.LADO,
      COORD_X: linha.COORD_X,
      COORD_Y: linha.COORD_Y,
      COORD_Z: linha.COORD_Z,
      ROTACAO_Y: linha.ROTACAO_Y,
      JA_EXISTE: tem.has(String(linha.CODIGO).toLowerCase()),
    };
  });
  return {
    total: (linhas || []).length,
    aCriar: aCriar,
    jaExistentes: jaExistentes,
    pulados: jaExistentes,
    porRua: Array.from(porRuaMap.values()),
    amostraTotal: amostraBase.length,
    amostra: amostraBase.slice(0, 50),
  };
}

async function codigosExistentes(client, tenantId, cdDeposito, codigos) {
  if (!codigos.length) return new Set();
  const r = await client.query(
    `SELECT LOWER(TRIM("CODIGO")) AS codigo
       FROM "WMS_ENDERECO"
      WHERE "TENANT_ID" = $1
        AND "CD_DEPOSITO" = $2::integer
        AND LOWER(TRIM("CODIGO")) = ANY($3::text[])`,
    [tenantId, cdDeposito, codigos]
  );
  return new Set((r.rows || []).map(function (row) { return row.codigo; }));
}

async function gradeDoDeposito(tenantId, body) {
  const params = parametrosGrade(body);
  if (params.err) return params;
  const dep = await depositoDoTenant(tenantId, params.ok.cdDeposito);
  if (!dep) return { err: 'Depósito não encontrado neste tenant.', status: 404 };
  if (dep.FGACTIVE === 'N') return { err: 'Depósito inativo não recebe endereço novo.', status: 409 };
  const nome = await pool.query(
    `SELECT "CODIGO" FROM "WMS_DEPOSITO" WHERE "CD_DEPOSITO" = $1::integer AND "TENANT_ID" = $2`,
    [params.ok.cdDeposito, tenantId]
  );
  const medidas = medidasDaGrade(body);
  if (medidas.err) return medidas;
  const sigla = siglaDoDeposito(nome.rows[0] && nome.rows[0].CODIGO);
  const deslocamentoX = await deslocamentoDaArea(pool, tenantId, params.ok.cdDeposito, params.ok.setor);
  const linhas = comDeslocamento(montarGradeEnderecos({
    sigla: sigla,
    setor: params.ok.setor,
    ruas: params.ok.ruas,
    predios: params.ok.predios,
    niveis: params.ok.niveis,
    posicoes: params.ok.posicoes,
    medidas: medidas.ok,
  }), deslocamentoX);
  return { ok: { params: params.ok, sigla: sigla, linhas: linhas, dep: dep, deslocamentoX: deslocamentoX } };
}

async function previsualizarGrade(tenantId, body) {
  const grade = await gradeDoDeposito(tenantId, body);
  if (grade.err) return grade;
  const codigos = grade.ok.linhas.map(function (linha) { return linha.CODIGO.toLowerCase(); });
  const existentes = await codigosExistentes(pool, tenantId, grade.ok.params.cdDeposito, codigos);
  return {
    ok: Object.assign({ sigla: grade.ok.sigla, deslocamentoX: grade.ok.deslocamentoX || 0 }, resumoGrade(grade.ok.linhas, existentes, {
      rua: body && (body.FILTRO_RUA || body.filtroRua),
      lado: body && (body.FILTRO_LADO || body.filtroLado),
    })),
  };
}

async function gerarEnderecosEmMassa(tenantId, sgUser, body) {
  const grade = await gradeDoDeposito(tenantId, body);
  if (grade.err) return grade;
  const rec = await recursosEndereco();
  if (!rec.cena) {
    return {
      err: 'As coordenadas 3D ainda não estão neste banco. Execute backend/scripts/adicionar_wms_endereco_cena3d_postgres.sql.',
      status: 503,
    };
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT "CD_DEPOSITO" FROM "WMS_DEPOSITO"
        WHERE "CD_DEPOSITO" = $1::integer AND "TENANT_ID" = $2
        FOR UPDATE`,
      [grade.ok.params.cdDeposito, tenantId]
    );
    const codigos = grade.ok.linhas.map(function (linha) { return linha.CODIGO.toLowerCase(); });
    const existentes = await codigosExistentes(client, tenantId, grade.ok.params.cdDeposito, codigos);
    const novos = grade.ok.linhas.filter(function (linha) {
      return !existentes.has(linha.CODIGO.toLowerCase());
    });
    const gravarGeometria = async function (linhasAlvo) {
      if (!linhasAlvo.length) return;
      await client.query(
        `UPDATE "WMS_ENDERECO" e
            SET "LADO" = x.lado,
                "COORD_X" = x.cx::numeric,
                "COORD_Y" = x.cy::numeric,
                "COORD_Z" = x.cz::numeric,
                "LARGURA_M" = x.largura::numeric,
                "PROFUNDIDADE_M" = x.profundidade::numeric,
                "ALTURA_M" = x.altura::numeric,
                "ALTURA_NIVEL_M" = x.altura_nivel::numeric,
                "LARGURA_CORREDOR_M" = x.corredor::numeric,
                "DISTANCIA_PREDIOS_M" = x.dist_predios::numeric,
                "DISTANCIA_RUAS_M" = x.dist_ruas::numeric,
                "ROTACAO_Y" = x.rot::numeric,
                "COR_SITUACAO" = x.cor,
                "FG_CAMINHAVEL" = 'N',
                "FG_COLISAO" = 'S',
                "DH_MAINTENANCE" = CURRENT_TIMESTAMP,
                "SG_USER" = $3
          FROM unnest(
            $4::text[], $5::text[], $6::numeric[], $7::numeric[], $8::numeric[],
            $9::numeric[], $10::numeric[], $11::numeric[], $12::numeric[],
            $13::numeric[], $14::numeric[], $15::numeric[], $16::numeric[], $17::text[]
          ) AS x(codigo, lado, cx, cy, cz, rot, largura, profundidade, altura, altura_nivel, corredor, dist_predios, dist_ruas, cor)
         WHERE e."TENANT_ID" = $1
           AND e."CD_DEPOSITO" = $2::integer
           AND LOWER(TRIM(e."CODIGO")) = LOWER(TRIM(x.codigo))`,
        [
          tenantId,
          grade.ok.params.cdDeposito,
          sgUser || null,
          linhasAlvo.map(function (linha) { return linha.CODIGO; }),
          linhasAlvo.map(function (linha) { return linha.LADO; }),
          linhasAlvo.map(function (linha) { return linha.COORD_X; }),
          linhasAlvo.map(function (linha) { return linha.COORD_Y; }),
          linhasAlvo.map(function (linha) { return linha.COORD_Z; }),
          linhasAlvo.map(function (linha) { return linha.ROTACAO_Y; }),
          linhasAlvo.map(function (linha) { return linha.LARGURA_M; }),
          linhasAlvo.map(function (linha) { return linha.PROFUNDIDADE_M; }),
          linhasAlvo.map(function (linha) { return linha.ALTURA_M; }),
          linhasAlvo.map(function (linha) { return linha.ALTURA_NIVEL_M; }),
          linhasAlvo.map(function (linha) { return linha.LARGURA_CORREDOR_M; }),
          linhasAlvo.map(function (linha) { return linha.DISTANCIA_PREDIOS_M; }),
          linhasAlvo.map(function (linha) { return linha.DISTANCIA_RUAS_M; }),
          linhasAlvo.map(function (linha) { return linha.COR_SITUACAO; }),
        ]
      );
    };
    if (novos.length) {
      const sql = rec.colunas
        ? `INSERT INTO "WMS_ENDERECO"
             ("TENANT_ID", "CD_DEPOSITO", "CODIGO", "SETOR", "RUA", "MODULO", "NIVEL", "POSICAO",
              "FGACTIVE", "OBSERVACAO", "SG_USER",
              "TP_ENDERECO", "SITUACAO", "QTD_CAPACIDADE", "PESO_MAX_KG", "VOLUME_MAX_M3",
              "FG_MONOPRODUTO", "FG_MONOLOTE", "CODIGO_BARRAS",
              "LADO", "COORD_X", "COORD_Y", "COORD_Z", "ROTACAO_Y",
              "LARGURA_M", "PROFUNDIDADE_M", "ALTURA_M", "ALTURA_NIVEL_M",
              "LARGURA_CORREDOR_M", "DISTANCIA_PREDIOS_M", "DISTANCIA_RUAS_M",
              "COR_SITUACAO", "FG_CAMINHAVEL", "FG_COLISAO")
           SELECT $1, $2::integer, x.codigo, $3, x.rua, x.modulo, x.nivel, x.posicao,
                  'S', NULL, $4, 'ARMAZENAGEM', 'LIVRE', NULL, NULL, NULL, 'S', NULL, NULL,
                  x.lado, x.cx::numeric, x.cy::numeric, x.cz::numeric, x.rot::numeric,
                  x.largura::numeric, x.profundidade::numeric, x.altura::numeric, x.altura_nivel::numeric,
                  x.corredor::numeric, x.dist_predios::numeric, x.dist_ruas::numeric,
                  x.cor, 'N', 'S'
             FROM unnest(
               $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[],
               $11::numeric[], $12::numeric[], $13::numeric[], $14::numeric[],
               $15::numeric[], $16::numeric[], $17::numeric[], $18::numeric[],
               $19::numeric[], $20::numeric[], $21::numeric[], $22::text[]
             ) AS x(codigo, rua, modulo, nivel, posicao, lado, cx, cy, cz, rot, largura, profundidade, altura, altura_nivel, corredor, dist_predios, dist_ruas, cor)`
        : `INSERT INTO "WMS_ENDERECO"
             ("TENANT_ID", "CD_DEPOSITO", "CODIGO", "SETOR", "RUA", "MODULO", "NIVEL", "POSICAO",
              "FGACTIVE", "OBSERVACAO", "SG_USER",
              "LADO", "COORD_X", "COORD_Y", "COORD_Z", "ROTACAO_Y",
              "LARGURA_M", "PROFUNDIDADE_M", "ALTURA_M", "ALTURA_NIVEL_M",
              "LARGURA_CORREDOR_M", "DISTANCIA_PREDIOS_M", "DISTANCIA_RUAS_M",
              "COR_SITUACAO", "FG_CAMINHAVEL", "FG_COLISAO")
           SELECT $1, $2::integer, x.codigo, $3, x.rua, x.modulo, x.nivel, x.posicao, 'S', NULL, $4,
                  x.lado, x.cx::numeric, x.cy::numeric, x.cz::numeric, x.rot::numeric,
                  x.largura::numeric, x.profundidade::numeric, x.altura::numeric, x.altura_nivel::numeric,
                  x.corredor::numeric, x.dist_predios::numeric, x.dist_ruas::numeric,
                  x.cor, 'N', 'S'
             FROM unnest(
               $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[],
               $11::numeric[], $12::numeric[], $13::numeric[], $14::numeric[],
               $15::numeric[], $16::numeric[], $17::numeric[], $18::numeric[],
               $19::numeric[], $20::numeric[], $21::numeric[], $22::text[]
             ) AS x(codigo, rua, modulo, nivel, posicao, lado, cx, cy, cz, rot, largura, profundidade, altura, altura_nivel, corredor, dist_predios, dist_ruas, cor)`;
      await client.query(sql, [
        tenantId,
        grade.ok.params.cdDeposito,
        grade.ok.params.setor,
        sgUser || null,
        novos.map(function (linha) { return linha.CODIGO; }),
        novos.map(function (linha) { return linha.RUA; }),
        novos.map(function (linha) { return linha.MODULO; }),
        novos.map(function (linha) { return linha.NIVEL; }),
        novos.map(function (linha) { return linha.POSICAO; }),
        novos.map(function (linha) { return linha.LADO; }),
        novos.map(function (linha) { return linha.COORD_X; }),
        novos.map(function (linha) { return linha.COORD_Y; }),
        novos.map(function (linha) { return linha.COORD_Z; }),
        novos.map(function (linha) { return linha.ROTACAO_Y; }),
        novos.map(function (linha) { return linha.LARGURA_M; }),
        novos.map(function (linha) { return linha.PROFUNDIDADE_M; }),
        novos.map(function (linha) { return linha.ALTURA_M; }),
        novos.map(function (linha) { return linha.ALTURA_NIVEL_M; }),
        novos.map(function (linha) { return linha.LARGURA_CORREDOR_M; }),
        novos.map(function (linha) { return linha.DISTANCIA_PREDIOS_M; }),
        novos.map(function (linha) { return linha.DISTANCIA_RUAS_M; }),
        novos.map(function (linha) { return linha.COR_SITUACAO; }),
      ]);
    }
    const ja = grade.ok.linhas.filter(function (linha) {
      return existentes.has(linha.CODIGO.toLowerCase());
    });
    await gravarGeometria(ja);
    await client.query(
      `UPDATE "WMS_DEPOSITO"
          SET "ORIGEM_X" = COALESCE("ORIGEM_X", 0),
              "ORIGEM_Y" = COALESCE("ORIGEM_Y", 0),
              "ORIGEM_Z" = COALESCE("ORIGEM_Z", 0)
        WHERE "CD_DEPOSITO" = $1::integer AND "TENANT_ID" = $2`,
      [grade.ok.params.cdDeposito, tenantId]
    );
    await client.query('COMMIT');
    const resumo = resumoGrade(grade.ok.linhas, existentes, {});
    return {
      ok: {
        criados: novos.length,
        jaExistentes: resumo.jaExistentes,
        pulados: resumo.pulados,
        total: resumo.total,
        porRua: resumo.porRua.map(function (rua) {
          return { RUA: rua.RUA, criados: rua.aCriar, jaExistentes: rua.jaExistentes, total: rua.total };
        }),
        prefixo: grade.ok.sigla + '-' + grade.ok.params.setor,
        cdDeposito: grade.ok.params.cdDeposito,
      },
    };
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (ignorar) { /* a transação já foi desfeita */ }
    if (duplicado(e)) {
      return { err: 'Outra geração gravou os mesmos códigos. Nada foi salvo pela metade. Abra a prévia de novo.', status: 409 };
    }
    throw e;
  } finally {
    client.release();
  }
}

async function cenaDeposito(tenantId, cdDeposito) {
  const id = inteiro(cdDeposito);
  if (id == null) return { err: 'Informe o depósito.', status: 400 };
  const rec = await recursosEndereco();
  if (!rec.cena) {
    return {
      err: 'As coordenadas 3D ainda não estão neste banco. Execute backend/scripts/adicionar_wms_endereco_cena3d_postgres.sql.',
      status: 503,
    };
  }
  const dep = await pool.query(
    `SELECT "CD_DEPOSITO", "CODIGO", "NOME",
            COALESCE("ORIGEM_X", 0) AS "ORIGEM_X",
            COALESCE("ORIGEM_Y", 0) AS "ORIGEM_Y",
            COALESCE("ORIGEM_Z", 0) AS "ORIGEM_Z"
       FROM "WMS_DEPOSITO"
      WHERE "CD_DEPOSITO" = $1::integer AND "TENANT_ID" = $2`,
    [id, tenantId]
  );
  if (!dep.rows[0]) return { err: 'Depósito não encontrado neste tenant.', status: 404 };
  const ends = await pool.query(
    (await sqlSelectEndereco()) + ` WHERE e."TENANT_ID" = $1 AND e."CD_DEPOSITO" = $2::integer
      ORDER BY e."RUA", e."MODULO", e."NIVEL", e."POSICAO"
      LIMIT 5000`,
    [tenantId, id]
  );
  const porEndereco = new Map();
  if (rec.ocupacao) {
    const ocup = await pool.query(
      `SELECT o."CD_ENDERECO", o."CD_DONO", p."CODIGO", p."NOME",
              NULLIF(TRIM(o."LOTE"), '') AS "LOTE",
              to_char(o."VALIDADE", 'YYYY-MM-DD') AS "VALIDADE",
              o."QTD", o."DH_ATUALIZACAO",
              dn."CODIGO" AS "DONO_CODIGO", dn."NOME" AS "DONO_NOME",
              mov."DH_REGISTRO", nf."DH_ENCERRAMENTO" AS "DT_ENTRADA_ARMAZEM"
         FROM "WMS_OCUPACAO_ENDERECO" o
         JOIN "WMS_PRODUTO_DONO" p
           ON p."CD_PRODUTO" = o."CD_PRODUTO" AND p."TENANT_ID" = o."TENANT_ID"
         LEFT JOIN "WMS_DONO_ESTOQUE" dn
           ON dn."CD_DONO" = o."CD_DONO" AND dn."TENANT_ID" = o."TENANT_ID"
         JOIN "WMS_ENDERECO" e
           ON e."CD_ENDERECO" = o."CD_ENDERECO" AND e."TENANT_ID" = o."TENANT_ID"
         LEFT JOIN LATERAL (
           SELECT m."DH_REGISTRO", m."REF_CD_NFE"
             FROM "WMS_MOVIMENTO_ENDERECO" m
            WHERE m."TENANT_ID" = o."TENANT_ID"
              AND m."CD_ENDERECO" = o."CD_ENDERECO"
              AND m."CD_PRODUTO" = o."CD_PRODUTO"
              AND m."TP_MOVIMENTO" = 'ALOCACAO'
              AND COALESCE(m."LOTE", '') = COALESCE(o."LOTE", '')
              AND COALESCE(m."VALIDADE", DATE '1970-01-01') = COALESCE(o."VALIDADE", DATE '1970-01-01')
            ORDER BY m."DH_REGISTRO" ASC
            LIMIT 1
         ) mov ON true
         LEFT JOIN "WMS_NFE_ENTRADA" nf
           ON nf."CD_NFE" = mov."REF_CD_NFE" AND nf."TENANT_ID" = o."TENANT_ID"
        WHERE o."TENANT_ID" = $1 AND e."CD_DEPOSITO" = $2::integer AND o."QTD" > 0
        ORDER BY p."CODIGO", o."LOTE"`,
      [tenantId, id]
    );
    (ocup.rows || []).forEach(function (row) {
      const lista = porEndereco.get(row.CD_ENDERECO) || [];
      lista.push({
        CODIGO: row.CODIGO,
        NOME: row.NOME,
        CD_DONO: row.CD_DONO != null ? Number(row.CD_DONO) : null,
        DONO: [row.DONO_CODIGO, row.DONO_NOME].filter(Boolean).join(' — '),
        LOTE: row.LOTE || '',
        VALIDADE: row.VALIDADE || '',
        QTD: Number(row.QTD),
        DT_ENTRADA_POSICAO: row.DH_ATUALIZACAO || null,
        DH_REGISTRO: row.DH_REGISTRO || null,
        DT_ENTRADA_ARMAZEM: row.DT_ENTRADA_ARMAZEM || null,
      });
      porEndereco.set(row.CD_ENDERECO, lista);
    });
  } else {
    const produtos = await pool.query(
      `SELECT v."CD_ENDERECO", p."CODIGO", p."NOME"
         FROM "WMS_PRODUTO_ENDERECO" v
         JOIN "WMS_PRODUTO_DONO" p
           ON p."CD_PRODUTO" = v."CD_PRODUTO" AND p."TENANT_ID" = v."TENANT_ID"
         JOIN "WMS_ENDERECO" e
           ON e."CD_ENDERECO" = v."CD_ENDERECO" AND e."TENANT_ID" = v."TENANT_ID"
        WHERE e."TENANT_ID" = $1 AND e."CD_DEPOSITO" = $2::integer
        ORDER BY p."CODIGO"`,
      [tenantId, id]
    );
    (produtos.rows || []).forEach(function (row) {
      const lista = porEndereco.get(row.CD_ENDERECO) || [];
      lista.push({ CODIGO: row.CODIGO, NOME: row.NOME, QTD: 0 });
      porEndereco.set(row.CD_ENDERECO, lista);
    });
  }
  const origem = dep.rows[0];
  return {
    ok: {
      deposito: {
        CD_DEPOSITO: Number(origem.CD_DEPOSITO),
        CODIGO: origem.CODIGO,
        NOME: origem.NOME,
        ORIGEM_X: Number(origem.ORIGEM_X),
        ORIGEM_Y: Number(origem.ORIGEM_Y),
        ORIGEM_Z: Number(origem.ORIGEM_Z),
      },
      enderecos: (ends.rows || []).map(function (row) {
        const item = mapEndereco(row);
        item.PRODUTOS = porEndereco.get(row.CD_ENDERECO) || [];
        return item;
      }),
    },
  };
}

module.exports = {
  recusarCampoDeSaldo,
  rotuloEndereco,
  siglaDoDeposito,
  montarGradeEnderecos,
  geometriaEndereco,
  medidasDaGrade,
  resumoGrade,
  listarDepositos,
  salvarDeposito,
  excluirDeposito,
  listarEnderecos,
  listarLocaisEndereco,
  salvarEndereco,
  previsualizarGrade,
  gerarEnderecosEmMassa,
  cenaDeposito,
  excluirEndereco,
  associarProduto,
  desassociarProduto,
  listarProdutosDoEndereco,
  listarEnderecosDoProduto,
  mapaEnderecos,
  anexarEnderecosNaPosicao,
};
