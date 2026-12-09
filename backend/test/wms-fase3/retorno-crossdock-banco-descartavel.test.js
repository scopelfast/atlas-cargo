'use strict';

/**
 * Volta da rua: a nota SAIU entra de novo em outra carreta.
 * A linha antiga permanece SAIU. Não grava movimento de estoque.
 * Banco temporário. Não usa atlas_cargo_prd.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const { Client } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const BANCO_OPERACIONAL = 'atlas_cargo_prd';
const dbName = ('atlas_wms_ret_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
  .replace(/[^a-z0-9_]/g, '');
const scripts = path.join(__dirname, '..', '..', 'scripts');

function cfg(database) {
  return {
    host: process.env.DB_HOST || process.env.DB_SERVER || 'localhost',
    port: parseInt(process.env.DB_PORT, 10) || 5432,
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '',
    database,
  };
}

function recusarOperacional(nome) {
  if (String(nome || '').toLowerCase() === BANCO_OPERACIONAL) {
    throw new Error('Recusa: teste apontou para atlas_cargo_prd.');
  }
}

async function conectarAdmin() {
  for (const nome of ['postgres', 'template1']) {
    recusarOperacional(nome);
    const client = new Client(cfg(nome));
    try {
      await client.connect();
      return client;
    } catch (e) {
      try { await client.end(); } catch (_) {}
    }
  }
  throw new Error('Não foi possível abrir um banco administrativo.');
}

const DDL = `
CREATE TABLE "WMS_NFE_ENTRADA" (
  "CD_NFE" SERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CHAVE_NFE" CHAR(44) NOT NULL,
  "NUMERO_NF" VARCHAR(20)
);
CREATE TABLE "WMS_MOVIMENTO_ESTOQUE" (
  "CD_MOVIMENTO" BIGSERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "QTD" NUMERIC(18, 6) NOT NULL
);
`;

let pool;
let carga;
let bancoCriado = false;
const tenant = 'default';

test.before(async () => {
  const admin = await conectarAdmin();
  try {
    await admin.query('CREATE DATABASE ' + dbName);
    bancoCriado = true;
  } finally {
    await admin.end();
  }
  const ddl = new Client(cfg(dbName));
  await ddl.connect();
  try {
    recusarOperacional(ddl.database);
    await ddl.query(DDL);
    await ddl.query(fs.readFileSync(path.join(scripts, 'wms_crossdocking_lotes_postgres.sql'), 'utf8'));
    await ddl.query(fs.readFileSync(path.join(scripts, 'adicionar_wms_crossdock_fase1_postgres.sql'), 'utf8'));
    await ddl.query(`
      ALTER TABLE "WMS_CROSSDOCK_LOTE_NFE" ADD COLUMN IF NOT EXISTS "ST_CROSS" VARCHAR(12) DEFAULT 'PENDENTE';
      ALTER TABLE "WMS_CROSSDOCK_LOTE_NFE" ADD COLUMN IF NOT EXISTS "FG_FISICA" CHAR(1) DEFAULT 'N';
      ALTER TABLE "WMS_CROSSDOCK_LOTE_NFE" ADD COLUMN IF NOT EXISTS "DH_SAIDA" TIMESTAMPTZ;
    `);
    await ddl.query(fs.readFileSync(path.join(scripts, 'adicionar_wms_crossdock_retorno_postgres.sql'), 'utf8'));
  } finally {
    await ddl.end();
  }
  process.env.DB_DATABASE = dbName;
  recusarOperacional(process.env.DB_DATABASE);
  pool = require('../../config/db').pool;
  assert.notStrictEqual(String(pool.options.database).toLowerCase(), BANCO_OPERACIONAL);
  carga = require('../../services/wms-crossdock-carga.service');
});

test.after(async () => {
  if (pool) {
    try { await pool.end(); } catch (_) {}
  }
  if (!bancoCriado) return;
  const admin = await conectarAdmin();
  try {
    await admin.query('DROP DATABASE IF EXISTS ' + dbName + ' WITH (FORCE)');
  } finally {
    await admin.end();
  }
});

async function lote(codigo) {
  const r = await pool.query(
    `INSERT INTO "WMS_CROSSDOCK_LOTE" ("TENANT_ID", "CODIGO", "FASE", "FGACTIVE")
     VALUES ($1, $2, 'RECEBIMENTO', 'S') RETURNING "CD_LOTE"`,
    [tenant, codigo]
  );
  return r.rows[0].CD_LOTE;
}

test('volta da rua entra de novo e preserva o SAIU, sem movimento de estoque', async () => {
  const nfe = await pool.query(
    `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CHAVE_NFE", "NUMERO_NF")
     VALUES ($1, $2, '000010') RETURNING "CD_NFE"`,
    [tenant, '1'.repeat(44)]
  );
  const cdNfe = nfe.rows[0].CD_NFE;
  const saida = await lote('CARRETA-SAIDA');
  const volta = await lote('CARRETA-VOLTA');
  await pool.query(
    `INSERT INTO "WMS_CROSSDOCK_LOTE_NFE"
       ("CD_LOTE", "CD_NFE", "TENANT_ID", "FG_OCUPA", "ST_CROSS", "FG_FISICA", "DH_SAIDA", "TP_ENTRADA")
     VALUES ($1, $2, $3, 'S', 'SAIU', 'S', CURRENT_TIMESTAMP, 'NORMAL')`,
    [saida, cdNfe, tenant]
  );
  const antes = await pool.query(`SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ESTOQUE"`);
  const resp = await carga.darEntradaRetorno(tenant, 'teste', volta, [String(cdNfe)]);
  assert.strictEqual(resp.entradas, 1);
  const antiga = await pool.query(
    `SELECT "ST_CROSS", "FG_OCUPA", "DH_SAIDA" IS NOT NULL AS tem_saida
       FROM "WMS_CROSSDOCK_LOTE_NFE" WHERE "CD_LOTE" = $1 AND "CD_NFE" = $2`,
    [saida, cdNfe]
  );
  assert.strictEqual(antiga.rows[0].ST_CROSS, 'SAIU');
  assert.strictEqual(String(antiga.rows[0].FG_OCUPA).trim(), 'N');
  assert.strictEqual(antiga.rows[0].tem_saida, true);
  const nova = await pool.query(
    `SELECT "ST_CROSS", "FG_OCUPA", "FG_FISICA", "TP_ENTRADA"
       FROM "WMS_CROSSDOCK_LOTE_NFE" WHERE "CD_LOTE" = $1 AND "CD_NFE" = $2`,
    [volta, cdNfe]
  );
  assert.strictEqual(nova.rows[0].ST_CROSS, 'ENTROU');
  assert.strictEqual(String(nova.rows[0].FG_OCUPA).trim(), 'S');
  assert.strictEqual(String(nova.rows[0].FG_FISICA).trim(), 'S');
  assert.strictEqual(nova.rows[0].TP_ENTRADA, 'RETORNO');
  const depois = await pool.query(`SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ESTOQUE"`);
  assert.strictEqual(depois.rows[0].n, antes.rows[0].n);
  await assert.rejects(
    () => carga.darEntradaRetorno(tenant, 'teste', volta, [String(cdNfe)]),
    (e) => e.status === 409 && /não saiu/.test(e.message)
  );
});

test('nota que ainda não saiu não recebe entrada de retorno', async () => {
  const nfe = await pool.query(
    `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CHAVE_NFE", "NUMERO_NF")
     VALUES ($1, $2, '000011') RETURNING "CD_NFE"`,
    [tenant, '2'.repeat(44)]
  );
  const cdNfe = nfe.rows[0].CD_NFE;
  const origem = await lote('CARRETA-ORIGEM');
  const volta = await lote('CARRETA-NOVA');
  await pool.query(
    `INSERT INTO "WMS_CROSSDOCK_LOTE_NFE"
       ("CD_LOTE", "CD_NFE", "TENANT_ID", "FG_OCUPA", "ST_CROSS", "TP_ENTRADA")
     VALUES ($1, $2, $3, 'S', 'ENTROU', 'NORMAL')`,
    [origem, cdNfe, tenant]
  );
  await assert.rejects(
    () => carga.darEntradaRetorno(tenant, 'teste', volta, [String(cdNfe)]),
    (e) => e.status === 409 && /ainda não saiu/.test(e.message)
  );
});
