'use strict';

/**
 * Classificação da posição de estoque: quanto da NF encerrada ainda está
 * vinculada a lote de cross-dock, e quanto o ledger já registrou como expedido.
 * Não cria saldo, não grava movimento e não altera disponível nem reserva.
 */

const { pool } = require('../config/db');

function schemaMissing(err) {
  return err && (err.code === '42P01' || err.code === '42703');
}

function donoParam(cdDonoOpt) {
  if (cdDonoOpt == null || String(cdDonoOpt).trim() === '') return null;
  const n = parseInt(cdDonoOpt, 10);
  return Number.isFinite(n) ? n : null;
}

function normTexto(v) {
  return String(v == null ? '' : v).trim();
}

function roundQtd(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.round(v);
}

function chaveSku(dono, produto) {
  return `${parseInt(dono, 10)}|${parseInt(produto, 10)}`;
}

function chaveDetalhe(dono, produto, lote, validade) {
  return `${chaveSku(dono, produto)}|${normTexto(lote)}|${normTexto(validade)}`;
}

function listaCodigos(v) {
  if (Array.isArray(v)) return v.map((c) => normTexto(c)).filter(Boolean);
  if (v == null) return [];
  const s = String(v).trim();
  if (!s) return [];
  const miolo = s.startsWith('{') && s.endsWith('}') ? s.slice(1, -1) : s;
  return miolo
    .split(',')
    .map((c) => normTexto(c).replace(/^"|"$/g, ''))
    .filter(Boolean);
}

/**
 * Uma NF entra uma vez, mesmo que esteja em mais de um lote (encerrado + aberto).
 * A quantidade é a da conferência; os códigos dos lotes se juntam.
 * @param {Array<object>} rows
 */
function agregarConferenciaVinculada(rows) {
  const visto = new Set();
  const acc = new Map();
  for (const row of rows || []) {
    const cdNfe = parseInt(row.CD_NFE, 10);
    const ord = parseInt(row.ORD, 10);
    const marca = `${cdNfe}#${ord}`;
    if (!Number.isFinite(cdNfe) || !Number.isFinite(ord) || visto.has(marca)) continue;
    visto.add(marca);
    const qtd = Number(row.QTD);
    const cdProd = parseInt(row.CD_PRODUTO, 10);
    const cdDono = parseInt(row.CD_DONO, 10);
    if (!(qtd > 0) || !Number.isFinite(cdProd) || !Number.isFinite(cdDono)) continue;
    const k = chaveDetalhe(cdDono, cdProd, row.LOTE, row.VALIDADE);
    let item = acc.get(k);
    if (!item) {
      item = {
        CD_DONO: cdDono,
        CD_PRODUTO: cdProd,
        LOTE: normTexto(row.LOTE),
        VALIDADE: normTexto(row.VALIDADE),
        QTD: 0,
        LOTES: new Set(),
      };
      acc.set(k, item);
    }
    item.QTD += qtd;
    for (const codigo of listaCodigos(row.CODIGOS)) item.LOTES.add(codigo);
  }
  return [...acc.values()].map((item) => ({
    CD_DONO: item.CD_DONO,
    CD_PRODUTO: item.CD_PRODUTO,
    LOTE: item.LOTE,
    VALIDADE: item.VALIDADE,
    QTD: item.QTD,
    LOTES: [...item.LOTES].sort(),
  }));
}

/**
 * Grava a classificação nas linhas já calculadas. Não mexe em saldo, reserva nem disponível.
 * @param {Array<object>} linhas
 * @param {Array<object>} detalhes — saída de agregarConferenciaVinculada
 * @param {Array<{CD_DONO:number, CD_PRODUTO:number, QTD:number}>} expedida
 */
function aplicarClassificacaoCrossdock(linhas, detalhes, expedida) {
  const detMap = new Map();
  const skuQtd = new Map();
  const skuLotes = new Map();
  for (const d of detalhes || []) {
    const k = chaveDetalhe(d.CD_DONO, d.CD_PRODUTO, d.LOTE, d.VALIDADE);
    const prev = detMap.get(k) || { qtd: 0, lotes: new Set() };
    prev.qtd += Number(d.QTD) || 0;
    for (const codigo of d.LOTES || []) {
      const t = normTexto(codigo);
      if (t) prev.lotes.add(t);
    }
    detMap.set(k, prev);
    const sk = chaveSku(d.CD_DONO, d.CD_PRODUTO);
    skuQtd.set(sk, (skuQtd.get(sk) || 0) + (Number(d.QTD) || 0));
    if (!skuLotes.has(sk)) skuLotes.set(sk, new Set());
    for (const codigo of d.LOTES || []) {
      const t = normTexto(codigo);
      if (t) skuLotes.get(sk).add(t);
    }
  }
  const expMap = new Map();
  for (const e of expedida || []) {
    expMap.set(chaveSku(e.CD_DONO, e.CD_PRODUTO), Number(e.QTD) || 0);
  }
  return (linhas || []).map((r) => {
    const sk = chaveSku(r.CD_DONO, r.CD_PRODUTO);
    const det = detMap.get(chaveDetalhe(r.CD_DONO, r.CD_PRODUTO, r.LOTE, r.VALIDADE));
    const lotesSku = skuLotes.get(sk);
    return {
      ...r,
      QTD_CROSSDOCK: det ? roundQtd(det.qtd) : 0,
      QTD_CROSSDOCK_SKU: roundQtd(skuQtd.get(sk) || 0),
      CROSSDOCK_LOTES: det ? [...det.lotes].sort().join(', ') : '',
      CROSSDOCK_LOTES_SKU: lotesSku ? [...lotesSku].sort().join(', ') : '',
      QTD_EXPEDIDA_SKU: roundQtd(expMap.get(sk) || 0),
    };
  });
}

const AVISO_CROSSDOCK =
  'Cross-dock é a quantidade da NF encerrada ainda vinculada ao lote. Ela já compõe o saldo físico e não é somada de novo. A fase do lote não altera a quantidade disponível para separação.';

async function consultarDetalhes(tenantId, cdDono, executor) {
  const q = executor || pool;
  const r = await q.query(
    `WITH vinculo AS (
       SELECT n."CD_NFE",
              n."TENANT_ID",
              array_agg(DISTINCT l."CODIGO" ORDER BY l."CODIGO") AS codigos
         FROM "WMS_CROSSDOCK_LOTE_NFE" n
         JOIN "WMS_CROSSDOCK_LOTE" l
           ON l."CD_LOTE" = n."CD_LOTE"
          AND l."TENANT_ID" = n."TENANT_ID"
        WHERE n."TENANT_ID" = $1
          AND n."DH_DESVINCULO" IS NULL
        GROUP BY n."CD_NFE", n."TENANT_ID"
     )
     SELECT e."CD_DONO",
            v."CD_NFE",
            elem.ord AS "ORD",
            CASE
              WHEN (elem.valor->>'cdProduto') ~ '^[0-9]+$' THEN (elem.valor->>'cdProduto')::integer
              ELSE NULL
            END AS "CD_PRODUTO",
            COALESCE(NULLIF(TRIM(elem.valor->>'lote'), ''), '') AS "LOTE",
            COALESCE(NULLIF(TRIM(elem.valor->>'validade'), ''), '') AS "VALIDADE",
            COALESCE(NULLIF(TRIM(elem.valor->>'qtdConvertida'), ''), '0')::numeric AS "QTD",
            v.codigos AS "CODIGOS"
       FROM vinculo v
       JOIN "WMS_NFE_ENTRADA" e
         ON e."CD_NFE" = v."CD_NFE"
        AND e."TENANT_ID" = v."TENANT_ID"
       CROSS JOIN LATERAL jsonb_array_elements(COALESCE(e."CONFERENCIA_JSON", '[]'::jsonb))
            WITH ORDINALITY AS elem(valor, ord)
      WHERE UPPER(TRIM(COALESCE(e."ST_RECEBIMENTO", ''))) = 'ENCERRADA'
        AND e."CD_DONO" IS NOT NULL
        AND ($2::integer IS NULL OR e."CD_DONO" = $2::integer)`,
    [tenantId, cdDono]
  );
  return r.rows || [];
}

async function consultarExpedida(tenantId, cdDono, executor) {
  const q = executor || pool;
  const r = await q.query(
    `SELECT "CD_DONO",
            "CD_PRODUTO",
            (-SUM("QTD"))::numeric AS "QTD"
       FROM "WMS_MOVIMENTO_ESTOQUE"
      WHERE "TENANT_ID" = $1
        AND "CD_DONO" IS NOT NULL
        AND "CD_PRODUTO" IS NOT NULL
        AND ($2::integer IS NULL OR "CD_DONO" = $2::integer)
        AND "TP_MOVIMENTO" IN ('EXPEDICAO_SAIDA', 'EXPEDICAO_ESTORNO')
      GROUP BY "CD_DONO", "CD_PRODUTO"`,
    [tenantId, cdDono]
  );
  return (r.rows || []).map((row) => ({
    CD_DONO: parseInt(row.CD_DONO, 10),
    CD_PRODUTO: parseInt(row.CD_PRODUTO, 10),
    QTD: Number(row.QTD) || 0,
  }));
}

/**
 * @param {import('pg').Pool|import('pg').PoolClient} [executor]
 */
async function anexarClassificacaoCrossdock(tenantId, cdDonoOpt, linhas, executor) {
  const base = linhas || [];
  if (!base.length) return { linhas: base, aviso: null };
  const cdDono = donoParam(cdDonoOpt);
  let detalhes;
  try {
    detalhes = await consultarDetalhes(tenantId, cdDono, executor);
  } catch (e) {
    if (schemaMissing(e)) return { linhas: base, aviso: null };
    throw e;
  }
  let expedida = [];
  try {
    expedida = await consultarExpedida(tenantId, cdDono, executor);
  } catch (e) {
    if (!schemaMissing(e)) throw e;
  }
  const aplicadas = aplicarClassificacaoCrossdock(
    base,
    agregarConferenciaVinculada(detalhes),
    expedida
  );
  const aviso = aplicadas.some((r) => Number(r.QTD_CROSSDOCK_SKU) > 0) ? AVISO_CROSSDOCK : null;
  return { linhas: aplicadas, aviso };
}

module.exports = {
  agregarConferenciaVinculada,
  aplicarClassificacaoCrossdock,
  anexarClassificacaoCrossdock,
  AVISO_CROSSDOCK,
};
