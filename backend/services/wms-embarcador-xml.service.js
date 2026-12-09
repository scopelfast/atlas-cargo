'use strict';

const { pool } = require('../config/db');

let colunaEmbarcadorOk = false;

function texto(v, max) {
  const s = String(v == null ? '' : v).trim();
  return s ? s.slice(0, max) : '';
}

function documentoFiscal(v) {
  const d = String(v == null ? '' : v).replace(/\D/g, '');
  if (!d) return null;
  if (d.length <= 11) return d.padStart(11, '0');
  if (d.length <= 14) return d.padStart(14, '0');
  return d.slice(-14);
}

function numeroEndereco(v) {
  const d = String(v == null ? '' : v).replace(/\D/g, '').slice(0, 9);
  if (!d) return 0;
  const n = parseInt(d, 10);
  return Number.isFinite(n) ? n : 0;
}

function cepNumero(v) {
  const d = String(v == null ? '' : v).replace(/\D/g, '').slice(0, 8);
  if (!d) return null;
  const n = parseInt(d, 10);
  return Number.isFinite(n) ? n : null;
}

async function garantirColuna(db) {
  if (colunaEmbarcadorOk) return;
  await db.query('ALTER TABLE "CADASTROGERAL" ADD COLUMN IF NOT EXISTS "FGEMBARCADOR" CHAR(1) DEFAULT \'N\'');
  colunaEmbarcadorOk = true;
}

async function buscarPorDocumento(db, tenantId, doc) {
  const r = await db.query(
    `SELECT "CDCADASTRO", COALESCE("FGEMBARCADOR", 'N') AS emb
       FROM "CADASTROGERAL"
      WHERE "TENANT_ID" = $1
        AND regexp_replace(COALESCE("CGCCPF", ''), '\\D', '', 'g') = $2
      ORDER BY "CDCADASTRO"
      LIMIT 1`,
    [tenantId, doc]
  );
  return r.rows[0] || null;
}

async function marcarEmbarcador(db, tenantId, id, sgUser) {
  await db.query(
    `UPDATE "CADASTROGERAL"
        SET "FGEMBARCADOR" = 'S',
            "DHMAINTENANCE" = CURRENT_TIMESTAMP,
            "SGUSER" = $3
      WHERE "CDCADASTRO" = $1::numeric AND "TENANT_ID" = $2
        AND COALESCE("FGEMBARCADOR", 'N') <> 'S'`,
    [id, tenantId, texto(sgUser, 50) || null]
  );
}

async function inserirEmbarcador(db, tenantId, sgUser, doc, emit) {
  const maxRes = await db.query('SELECT COALESCE(MAX("CDCADASTRO"), 0)::numeric + 1 AS m FROM "CADASTROGERAL"');
  const novoId = Number(maxRes.rows[0].m);
  const nome = texto(emit.nome, 60);
  const fantasia = texto(emit.fantasia, 30) || nome.slice(0, 30);
  const endereco = texto(emit.endereco, 100) || 'Não informado';
  const bairro = texto(emit.bairro, 30) || 'Não informado';
  const fone = texto(String(emit.fone || '').replace(/\D/g, ''), 15) || '0';
  await db.query(
    `INSERT INTO "CADASTROGERAL" (
       "CDCADASTRO", "CGCCPF", "RZSOCIAL", "NMFANTASIA", "FGFISICAJURIDICA",
       "CEP", "ENDERECO", "NRENDERECO", "COMPLEND", "BAIRRO", "NRCELULAR",
       "FGACTIVE", "FGTIPOCADASTRO", "FGEMBARCADOR", "FGRASTREADO",
       "DHMAINTENANCE", "SGUSER", "SERVERORIG", "TENANT_ID"
     ) VALUES (
       $1::numeric, $2, $3, $4, $5,
       $6, $7, $8, $9, $10, $11,
       'A', 'B', 'S', 'N',
       CURRENT_TIMESTAMP, $12, 'XmlNfe', $13
     )`,
    [
      novoId,
      doc,
      nome,
      fantasia,
      doc.length > 11 ? 'J' : 'F',
      cepNumero(emit.cep),
      endereco,
      numeroEndereco(emit.numero),
      texto(emit.complemento, 60) || null,
      bairro,
      fone,
      texto(sgUser, 50) || null,
      tenantId,
    ]
  );
  return novoId;
}

/**
 * O emitente da NF entra no Cadastro Geral com a marca Embarcador.
 * Cadastro que já existe neste tenant só ganha a marca. Não altera nome nem endereço.
 * @returns {Promise<number|null>} CDCADASTRO
 */
async function garantirEmbarcadorDoEmitente(tenantId, sgUser, emit) {
  const doc = documentoFiscal(emit && emit.cnpj);
  const nome = texto(emit && emit.nome, 60);
  if (!tenantId || !doc || !nome) return null;
  await garantirColuna(pool);
  const ja = await buscarPorDocumento(pool, tenantId, doc);
  if (ja) {
    if (String(ja.emb).trim() !== 'S') await marcarEmbarcador(pool, tenantId, ja.CDCADASTRO, sgUser);
    return Number(ja.CDCADASTRO);
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(81420028)');
    const deNovo = await buscarPorDocumento(client, tenantId, doc);
    if (deNovo) {
      if (String(deNovo.emb).trim() !== 'S') await marcarEmbarcador(client, tenantId, deNovo.CDCADASTRO, sgUser);
      await client.query('COMMIT');
      return Number(deNovo.CDCADASTRO);
    }
    const novoId = await inserirEmbarcador(client, tenantId, sgUser, doc, emit);
    await client.query('COMMIT');
    return novoId;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    if (e && e.code === '23505') {
      const row = await buscarPorDocumento(pool, tenantId, doc);
      if (row) {
        if (String(row.emb).trim() !== 'S') await marcarEmbarcador(pool, tenantId, row.CDCADASTRO, sgUser);
        return Number(row.CDCADASTRO);
      }
    }
    throw e;
  } finally {
    client.release();
  }
}

/** Preenche o embarcador da carreta só quando o campo ainda está vazio. */
async function atribuirEmbarcadorSeVazio(tenantId, cdLote, cdCadastro) {
  const cd = Number(cdCadastro);
  const lote = Number(cdLote);
  if (!tenantId || !Number.isFinite(cd) || !Number.isFinite(lote)) return;
  await pool.query(
    `UPDATE "WMS_CROSSDOCK_LOTE"
        SET "CD_EMBARCADOR" = $3::numeric,
            "DH_MAINTENANCE" = CURRENT_TIMESTAMP
      WHERE "CD_LOTE" = $1::integer
        AND "TENANT_ID" = $2
        AND "CD_EMBARCADOR" IS NULL`,
    [lote, tenantId, cd]
  );
}

module.exports = {
  documentoFiscal,
  garantirEmbarcadorDoEmitente,
  atribuirEmbarcadorSeVazio,
};
