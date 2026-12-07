'use strict';

const { pool } = require('../config/db');

function schemaMissing(err) {
  return err && (err.code === '42P01' || err.code === '42703');
}

function texto(v, max) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  return s.slice(0, max);
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function dataIso(v) {
  if (!v) return '';
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const m = String(v.getMonth() + 1).padStart(2, '0');
    const d = String(v.getDate()).padStart(2, '0');
    return v.getFullYear() + '-' + m + '-' + d;
  }
  const s = String(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function nItemDaChave(chave) {
  const parte = String(chave || '').split('_')[1];
  if (!/^[0-9]+$/.test(parte || '')) return null;
  return parseInt(parte, 10);
}

function mapEtiqueta(row) {
  return {
    CD_UNIDADE: Number(row.CD_UNIDADE),
    CODIGO: row.CODIGO,
    NUMERO_NF: row.NUMERO_NF || '',
    SERIE: row.SERIE || '',
    CHAVE_NFE: String(row.CHAVE_NFE || '').trim(),
    nItem: row.N_ITEM != null ? Number(row.N_ITEM) : null,
    codigoProduto: row.SKU || '',
    descricao: row.NOME || '',
    lote: row.LOTE || '',
    validade: dataIso(row.VALIDADE),
    qtd: num(row.QTD),
    posicao: row.POSICAO || '',
    dono: [row.DONO_COD, row.DONO_NOME].filter(Boolean).join(' — '),
  };
}

const SQL_LISTA = `
  SELECT u."CD_UNIDADE", u."CODIGO", u."LOTE", u."VALIDADE", u."QTD", u."N_ITEM",
         n."NUMERO_NF", n."SERIE", n."CHAVE_NFE",
         p."CODIGO" AS "SKU", p."NOME",
         e."CODIGO" AS "POSICAO",
         d."CODIGO" AS "DONO_COD", d."NOME" AS "DONO_NOME"
    FROM "WMS_UNIDADE_LOGISTICA" u
    JOIN "WMS_NFE_ENTRADA" n
      ON n."CD_NFE" = u."REF_CD_NFE" AND n."TENANT_ID" = u."TENANT_ID"
    JOIN "WMS_PRODUTO_DONO" p
      ON p."CD_PRODUTO" = u."CD_PRODUTO" AND p."TENANT_ID" = u."TENANT_ID"
    JOIN "WMS_DONO_ESTOQUE" d
      ON d."CD_DONO" = u."CD_DONO" AND d."TENANT_ID" = u."TENANT_ID"
    LEFT JOIN "WMS_ENDERECO" e
      ON e."CD_ENDERECO" = u."CD_ENDERECO" AND e."TENANT_ID" = u."TENANT_ID"
   WHERE u."TENANT_ID" = $1
     AND u."REF_CD_NFE" = $2::integer
     AND u."ST_UNIDADE" <> 'CANCELADA'
   ORDER BY u."N_ITEM" NULLS LAST, u."CD_UNIDADE"
`;

function filtrosNf(extra) {
  const f = extra || {};
  const cdNfe = parseInt(f.cdNfe, 10);
  const cdDono = parseInt(f.cdDono, 10);
  return {
    cdNfe: Number.isFinite(cdNfe) ? cdNfe : null,
    cdDono: Number.isFinite(cdDono) ? cdDono : null,
    serie: texto(f.serie, 15),
  };
}

function mapCandidata(row) {
  return {
    CD_NFE: Number(row.CD_NFE),
    NUMERO_NF: row.NUMERO_NF || '',
    SERIE: row.SERIE || '',
    CHAVE_NFE: String(row.CHAVE_NFE || '').trim(),
    emitente: row.XNOME_EMIT || '',
    emissao: dataIso(row.DH_EMISSAO),
    dono: [row.DONO_COD, row.DONO_NOME].filter(Boolean).join(' — '),
    paletes: Number(row.PALETES) || 0,
  };
}

const SQL_NOTAS = `
  SELECT n."CD_NFE", n."NUMERO_NF", n."SERIE", n."CHAVE_NFE",
         n."XNOME_EMIT", n."DH_EMISSAO",
         d."CODIGO" AS "DONO_COD", d."NOME" AS "DONO_NOME",
         (SELECT COUNT(*)::int FROM "WMS_UNIDADE_LOGISTICA" u
           WHERE u."TENANT_ID" = n."TENANT_ID"
             AND u."REF_CD_NFE" = n."CD_NFE"
             AND u."ST_UNIDADE" <> 'CANCELADA') AS "PALETES"
    FROM "WMS_NFE_ENTRADA" n
    LEFT JOIN "WMS_DONO_ESTOQUE" d
      ON d."CD_DONO" = n."CD_DONO" AND d."TENANT_ID" = n."TENANT_ID"
`;

async function notaPorId(db, tenantId, cdNfe) {
  const r = await db.query(
    SQL_NOTAS + ` WHERE n."TENANT_ID" = $1 AND n."CD_NFE" = $2::integer`,
    [tenantId, cdNfe]
  );
  if (!r.rows[0]) return { err: 'NF não encontrada neste tenant.', status: 404 };
  return { ok: r.rows[0] };
}

async function resolverNf(db, tenantId, bruto, extra) {
  const f = filtrosNf(extra);
  const q = texto(bruto, 44);
  if (f.cdNfe) return notaPorId(db, tenantId, f.cdNfe);
  if (!q) return { err: 'Informe o número, a chave da NF ou o código do palete.', status: 400 };
  if (/^PLT\d+$/i.test(q)) {
    const u = await db.query(
      `SELECT "REF_CD_NFE" FROM "WMS_UNIDADE_LOGISTICA"
        WHERE "TENANT_ID" = $1 AND UPPER("CODIGO") = UPPER($2) AND "ST_UNIDADE" <> 'CANCELADA'`,
      [tenantId, q]
    );
    const cd = u.rows[0] && u.rows[0].REF_CD_NFE;
    if (cd == null) return { err: 'Palete não encontrado.', status: 404 };
    return notaPorId(db, tenantId, cd);
  }
  const digitos = q.replace(/\D/g, '');
  const params = [tenantId, q, digitos];
  let sql = SQL_NOTAS + `
    WHERE n."TENANT_ID" = $1
      AND (
        LOWER(TRIM(n."NUMERO_NF")) = LOWER($2)
        OR TRIM(n."CHAVE_NFE") = $2
        OR ($3 <> '' AND regexp_replace(COALESCE(n."CHAVE_NFE", ''), '\\D', '', 'g') = $3)
      )`;
  if (f.cdDono) {
    params.push(f.cdDono);
    sql += ` AND n."CD_DONO" = $${params.length}::integer`;
  }
  if (f.serie) {
    params.push(f.serie);
    sql += ` AND TRIM(COALESCE(n."SERIE", '')) = $${params.length}`;
  }
  sql += ` ORDER BY n."DH_EMISSAO" DESC NULLS LAST, n."CD_NFE" DESC LIMIT 21`;
  const r = await db.query(sql, params);
  if (!r.rows.length) return { err: 'NF não encontrada neste tenant.', status: 404 };
  if (r.rows.length === 1) return { ok: r.rows[0] };
  return {
    ok: {
      ambiguo: true,
      mensagem: 'Há mais de uma NF com esse número. Escolha a chave para não misturar.',
      cortado: r.rows.length > 20,
      candidatas: r.rows.slice(0, 20).map(mapCandidata),
    },
  };
}

function packDaNota(nf, etiquetas, extra) {
  return Object.assign({
    CD_NFE: Number(nf.CD_NFE),
    NUMERO_NF: nf.NUMERO_NF || '',
    SERIE: nf.SERIE || '',
    CHAVE_NFE: String(nf.CHAVE_NFE || '').trim(),
    donoNota: [nf.DONO_COD, nf.DONO_NOME].filter(Boolean).join(' — '),
    emitente: nf.XNOME_EMIT || '',
    emissao: dataIso(nf.DH_EMISSAO),
    etiquetas: etiquetas,
  }, extra || {});
}

async function garantirUnidadeDoMovimento(db, tenantId, sgUser, mov) {
  if (!mov || String(mov.TP_MOVIMENTO) !== 'ALOCACAO' || mov.REF_CD_NFE == null) return null;
  const idMov = mov.CD_MOVIMENTO_ENDERECO;
  if (idMov == null) return null;
  const ja = await db.query(
    `SELECT "CODIGO" FROM "WMS_UNIDADE_LOGISTICA"
      WHERE "TENANT_ID" = $1 AND "REF_CD_MOVIMENTO" = $2::bigint`,
    [tenantId, idMov]
  );
  if (ja.rows[0]) return ja.rows[0].CODIGO;
  const seq = await db.query(`SELECT nextval('seq_wms_unidade_codigo') AS n`);
  const codigo = 'PLT' + String(seq.rows[0].n).padStart(6, '0');
  try {
    await db.query(
      `INSERT INTO "WMS_UNIDADE_LOGISTICA" (
         "TENANT_ID", "CODIGO", "TP_UNIDADE", "CD_DONO", "CD_PRODUTO", "LOTE", "VALIDADE", "QTD",
         "CD_ENDERECO", "REF_CD_NFE", "N_ITEM", "REF_CD_MOVIMENTO", "ST_UNIDADE", "SG_USER"
       ) VALUES (
         $1, $2, 'PALETE', $3::integer, $4::integer, $5, $6::date, $7::numeric,
         $8::integer, $9::integer, $10::integer, $11::bigint, 'ARMAZENADA', $12
       )`,
      [
        tenantId,
        codigo,
        mov.CD_DONO,
        mov.CD_PRODUTO,
        mov.LOTE || null,
        mov.VALIDADE || null,
        num(mov.QTD).toFixed(6),
        mov.CD_ENDERECO,
        mov.REF_CD_NFE,
        nItemDaChave(mov.IDEMPOTENCY_KEY),
        idMov,
        sgUser || null,
      ]
    );
  } catch (e) {
    if (e.code !== '23505') throw e;
    const deNovo = await db.query(
      `SELECT "CODIGO" FROM "WMS_UNIDADE_LOGISTICA"
        WHERE "TENANT_ID" = $1 AND "REF_CD_MOVIMENTO" = $2::bigint`,
      [tenantId, idMov]
    );
    return deNovo.rows[0] ? deNovo.rows[0].CODIGO : null;
  }
  return codigo;
}

async function listar(tenantId, nfBruta, extra) {
  const nf = await resolverNf(pool, tenantId, nfBruta, extra);
  if (nf.err) return nf;
  if (nf.ok && nf.ok.ambiguo) return nf;
  const r = await pool.query(SQL_LISTA, [tenantId, nf.ok.CD_NFE]);
  return { ok: packDaNota(nf.ok, (r.rows || []).map(mapEtiqueta)) };
}

async function gerar(tenantId, sgUser, nfBruta, extra) {
  const nf = await resolverNf(pool, tenantId, nfBruta, extra);
  if (nf.err) return nf;
  if (nf.ok && nf.ok.ambiguo) return nf;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const movs = await client.query(
      `SELECT * FROM "WMS_MOVIMENTO_ENDERECO"
        WHERE "TENANT_ID" = $1
          AND "REF_CD_NFE" = $2::integer
          AND "TP_MOVIMENTO" = 'ALOCACAO'
        ORDER BY "CD_MOVIMENTO_ENDERECO"`,
      [tenantId, nf.ok.CD_NFE]
    );
    let novas = 0;
    for (const mov of movs.rows) {
      const antes = await client.query(
        `SELECT 1 FROM "WMS_UNIDADE_LOGISTICA"
          WHERE "TENANT_ID" = $1 AND "REF_CD_MOVIMENTO" = $2::bigint`,
        [tenantId, mov.CD_MOVIMENTO_ENDERECO]
      );
      const codigo = await garantirUnidadeDoMovimento(client, tenantId, sgUser, mov);
      if (codigo && !antes.rows.length) novas += 1;
    }
    await client.query('COMMIT');
    const lista = await pool.query(SQL_LISTA, [tenantId, nf.ok.CD_NFE]);
    return { ok: packDaNota(nf.ok, (lista.rows || []).map(mapEtiqueta), { novas: novas }) };
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (e2) { /* ignore */ }
    throw e;
  } finally {
    client.release();
  }
}

module.exports = {
  schemaMissing,
  garantirUnidadeDoMovimento,
  listar,
  gerar,
};
