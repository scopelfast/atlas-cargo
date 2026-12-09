'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const { Client } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const BANCO_OPERACIONAL = 'atlas_cargo_prd';
const dbName = ('atlas_wms_palete_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
  .replace(/[^a-z0-9_]/g, '');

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
  throw new Error('Sem banco administrativo para o teste do palete.');
}

function lerSql(nome) {
  return fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', nome), 'utf8');
}

test('mover palete, carregar parcial e guardar a sobra não mexe no saldo', { concurrency: false }, async (t) => {
  recusarOperacional(dbName);
  const admin = await conectarAdmin();
  await admin.query('CREATE DATABASE ' + dbName);
  await admin.end();
  const ddl = new Client(cfg(dbName));
  await ddl.connect();
  try {
    await ddl.query(`
      CREATE TABLE "WMS_DONO_ESTOQUE" (
        "CD_DONO" INTEGER PRIMARY KEY,
        "TENANT_ID" VARCHAR(64) NOT NULL,
        "CODIGO" VARCHAR(32),
        "NOME" VARCHAR(120)
      );
      CREATE TABLE "WMS_PRODUTO_DONO" (
        "CD_PRODUTO" INTEGER PRIMARY KEY,
        "TENANT_ID" VARCHAR(64) NOT NULL,
        "CD_DONO" INTEGER NOT NULL,
        "CODIGO" VARCHAR(128) NOT NULL,
        "NOME" VARCHAR(200) NOT NULL
      );
      CREATE TABLE "WMS_NFE_ENTRADA" (
        "CD_NFE" SERIAL PRIMARY KEY,
        "TENANT_ID" VARCHAR(64) NOT NULL,
        "CD_DONO" INTEGER,
        "CHAVE_NFE" CHAR(44) NOT NULL,
        "NUMERO_NF" VARCHAR(20),
        "CONFERENCIA_JSON" JSONB,
        "ST_RECEBIMENTO" VARCHAR(20) NOT NULL DEFAULT 'ABERTA'
      );
      CREATE TABLE "WMS_MOVIMENTO_ESTOQUE" (
        "CD_MOVIMENTO" BIGSERIAL PRIMARY KEY,
        "TENANT_ID" VARCHAR(64) NOT NULL,
        "CD_DONO" INTEGER NOT NULL,
        "CD_PRODUTO" INTEGER NOT NULL,
        "QTD" NUMERIC(18, 6) NOT NULL,
        "TP_MOVIMENTO" VARCHAR(40)
      );
    `);
    await ddl.query(lerSql('adicionar_wms_endereco_informativo_postgres.sql'));
    await ddl.query(lerSql('adicionar_wms_endereco_cena3d_postgres.sql'));
    await ddl.query(lerSql('adicionar_wms_ocupacao_endereco_postgres.sql'));
    await ddl.query(lerSql('adicionar_wms_unidade_logistica_postgres.sql'));
    await ddl.query(lerSql('adicionar_wms_palete_movimentacao_postgres.sql'));
    await ddl.query(`
      CREATE TABLE "WMS_CARGA_PROGRAMADA" (
        "CD_CARGA" SERIAL PRIMARY KEY,
        "TENANT_ID" VARCHAR(64) NOT NULL,
        "ST_CARGA" VARCHAR(20) NOT NULL DEFAULT 'RASCUNHO'
      );
      CREATE TABLE "WMS_NFE_SAIDA" (
        "CD_NFE_SAIDA" SERIAL PRIMARY KEY,
        "TENANT_ID" VARCHAR(64) NOT NULL,
        "CD_DONO" INTEGER,
        "NUMERO_NF" VARCHAR(20),
        "LINHAS_JSON" JSONB
      );
      CREATE TABLE "WMS_CARGA_PROGRAMADA_NFE" (
        "CD_CARGA" INTEGER NOT NULL,
        "CD_NFE_SAIDA" INTEGER NOT NULL
      );
      CREATE TABLE "WMS_EXPEDICAO_CARGA" (
        "CD_CARGA" INTEGER PRIMARY KEY,
        "TENANT_ID" VARCHAR(64) NOT NULL,
        "ST_EXPEDICAO" VARCHAR(24)
      );
    `);
    await ddl.query(`
      INSERT INTO "WMS_DONO_ESTOQUE" ("CD_DONO", "TENANT_ID", "CODIGO", "NOME")
      VALUES (1, 'default', 'CLI01', 'Cliente 01');
      INSERT INTO "WMS_PRODUTO_DONO" ("CD_PRODUTO", "TENANT_ID", "CD_DONO", "CODIGO", "NOME")
      VALUES (10, 'default', 1, 'SKU001', 'Produto Teste 001');
      INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "ST_RECEBIMENTO", "CONFERENCIA_JSON")
      VALUES ('default', 1, '00000000000000000000000000000000000000000001', 'ENCERRADA',
        '[{"cdProduto":"10","qtdConvertida":"10"}]'::jsonb);
      INSERT INTO "WMS_DEPOSITO" ("TENANT_ID", "CODIGO", "NOME") VALUES ('default', 'DEP01', 'Deposito 01');
    `);
    const dep = await ddl.query(`SELECT "CD_DEPOSITO" FROM "WMS_DEPOSITO" WHERE "TENANT_ID" = 'default'`);
    const cdDep = dep.rows[0].CD_DEPOSITO;
    await ddl.query(
      `INSERT INTO "WMS_ENDERECO" ("TENANT_ID", "CD_DEPOSITO", "CODIGO")
       VALUES ('default', $1, 'A-01'), ('default', $1, 'B-01')`,
      [cdDep]
    );
    const ends = await ddl.query(
      `SELECT "CD_ENDERECO", "CODIGO" FROM "WMS_ENDERECO" WHERE "TENANT_ID" = 'default' ORDER BY "CODIGO"`
    );
    const a = ends.rows[0].CD_ENDERECO;
    const b = ends.rows[1].CD_ENDERECO;
    await ddl.query(
      `INSERT INTO "WMS_OCUPACAO_ENDERECO"
         ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "CD_ENDERECO", "QTD")
       VALUES ('default', 1, 10, $1, 10)`,
      [a]
    );
    await ddl.query(
      `INSERT INTO "WMS_UNIDADE_LOGISTICA"
         ("TENANT_ID", "CODIGO", "CD_DONO", "CD_PRODUTO", "QTD", "CD_ENDERECO", "ST_UNIDADE")
       VALUES ('default', 'PLT000100', 1, 10, 10, $1, 'ARMAZENADA')`,
      [a]
    );
    await ddl.query(`INSERT INTO "WMS_CARGA_PROGRAMADA" ("TENANT_ID") VALUES ('default')`);
    const cargaSeed = await ddl.query(`SELECT "CD_CARGA" FROM "WMS_CARGA_PROGRAMADA" LIMIT 1`);
    await ddl.query(
      `INSERT INTO "WMS_NFE_SAIDA" ("TENANT_ID", "CD_DONO", "NUMERO_NF", "LINHAS_JSON")
       VALUES ('default', 1, '000401', '[{"cProd":"SKU001","qCom":"4"}]'::jsonb)`
    );
    const nfSeed = await ddl.query(`SELECT "CD_NFE_SAIDA" FROM "WMS_NFE_SAIDA" LIMIT 1`);
    await ddl.query(
      `INSERT INTO "WMS_CARGA_PROGRAMADA_NFE" ("CD_CARGA", "CD_NFE_SAIDA") VALUES ($1, $2)`,
      [cargaSeed.rows[0].CD_CARGA, nfSeed.rows[0].CD_NFE_SAIDA]
    );
    process.env.DB_DATABASE = dbName;
    recusarOperacional(process.env.DB_DATABASE);
    const palete = require('../../services/wms-palete-movimentacao.service');

    await t.test('mudar de endereço conserva o código e o saldo', async () => {
      const antes = await ddl.query(`SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ESTOQUE"`);
      const r = await palete.mover('default', 'op', {
        codigo: 'PLT000100',
        cdEndereco: b,
        IDEMPOTENCY_KEY: 'mover-1',
      });
      assert.strictEqual(r.err, undefined);
      assert.strictEqual(r.ok.palete.CODIGO, 'PLT000100');
      assert.strictEqual(r.ok.palete.CD_ENDERECO, b);
      assert.strictEqual(r.ok.palete.ST_UNIDADE, 'ARMAZENADA');
      const ocupA = await ddl.query(`SELECT COALESCE(SUM("QTD"), 0)::float AS q FROM "WMS_OCUPACAO_ENDERECO" WHERE "CD_ENDERECO" = $1`, [a]);
      const ocupB = await ddl.query(`SELECT COALESCE(SUM("QTD"), 0)::float AS q FROM "WMS_OCUPACAO_ENDERECO" WHERE "CD_ENDERECO" = $1`, [b]);
      assert.strictEqual(Number(ocupA.rows[0].q), 0);
      assert.strictEqual(Number(ocupB.rows[0].q), 10);
      const depois = await ddl.query(`SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ESTOQUE"`);
      assert.strictEqual(depois.rows[0].n, antes.rows[0].n);
    });

    await t.test('quantidade digitada diferente da nota não sai', async () => {
      const carga = await ddl.query(`SELECT "CD_CARGA" FROM "WMS_CARGA_PROGRAMADA" LIMIT 1`);
      const r = await palete.carregarNaCarga('default', 'op', {
        codigo: 'PLT000100',
        cdCarga: carga.rows[0].CD_CARGA,
        qtd: 7,
        IDEMPOTENCY_KEY: 'carga-errada',
      });
      assert.ok(r.err);
      assert.strictEqual(r.status, 409);
      const ainda = await ddl.query(`SELECT "ST_UNIDADE", "QTD"::float AS q FROM "WMS_UNIDADE_LOGISTICA" WHERE "CODIGO" = 'PLT000100'`);
      assert.strictEqual(ainda.rows[0].ST_UNIDADE, 'ARMAZENADA');
      assert.strictEqual(Number(ainda.rows[0].q), 10);
    });

    await t.test('carga parcial gera sobra e o palete original sai da posição', async () => {
      const carga = await ddl.query(`SELECT "CD_CARGA" FROM "WMS_CARGA_PROGRAMADA" LIMIT 1`);
      const leitura = await palete.conferir('default', { codigo: 'PLT000100', cdCarga: carga.rows[0].CD_CARGA });
      assert.strictEqual(leitura.err, undefined);
      assert.strictEqual(leitura.ok.qtdSai, 4);
      assert.strictEqual(leitura.ok.sobraQtd, 6);
      assert.ok(leitura.ok.mensagem.indexOf('outra etiqueta') > 0);
      const r = await palete.carregarNaCarga('default', 'op', {
        codigo: 'PLT000100',
        cdCarga: carga.rows[0].CD_CARGA,
        qtd: 4,
        IDEMPOTENCY_KEY: 'carga-1',
      });
      assert.strictEqual(r.err, undefined);
      assert.strictEqual(r.ok.completo, false);
      assert.strictEqual(r.ok.palete.ST_UNIDADE, 'EXPEDIDA');
      assert.strictEqual(r.ok.palete.QTD, 4);
      assert.strictEqual(r.ok.palete.CD_ENDERECO, null);
      assert.strictEqual(r.ok.sobra.ST_UNIDADE, 'ABERTA');
      assert.strictEqual(r.ok.sobra.QTD, 6);
      assert.strictEqual(r.ok.sobra.CD_ENDERECO, null);
      assert.ok(r.ok.sobra.CODIGO.indexOf('PLT') === 0);
      assert.notStrictEqual(r.ok.sobra.CODIGO, 'PLT000100');
      const ocupB = await ddl.query(`SELECT COALESCE(SUM("QTD"), 0)::float AS q FROM "WMS_OCUPACAO_ENDERECO" WHERE "CD_ENDERECO" = $1`, [b]);
      assert.strictEqual(Number(ocupB.rows[0].q), 0);
      const saldo = await ddl.query(`SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ESTOQUE"`);
      assert.strictEqual(saldo.rows[0].n, 0);
      const volta = await palete.reacondicionar('default', 'op', {
        codigo: r.ok.sobra.CODIGO,
        cdEndereco: a,
        IDEMPOTENCY_KEY: 'volta-1',
      });
      assert.strictEqual(volta.err, undefined);
      assert.strictEqual(volta.ok.palete.ST_UNIDADE, 'ARMAZENADA');
      assert.strictEqual(volta.ok.palete.CD_ENDERECO, a);
      const ocupA = await ddl.query(`SELECT COALESCE(SUM("QTD"), 0)::float AS q FROM "WMS_OCUPACAO_ENDERECO" WHERE "CD_ENDERECO" = $1`, [a]);
      assert.strictEqual(Number(ocupA.rows[0].q), 6);
    });
  } finally {
    try {
      const db = require('../../config/db');
      if (db.pool && process.env.DB_DATABASE === dbName) await db.pool.end();
    } catch (_) {}
    await ddl.end();
    const drop = await conectarAdmin();
    await drop.query('DROP DATABASE IF EXISTS ' + dbName + ' WITH (FORCE)');
    await drop.end();
  }
});
