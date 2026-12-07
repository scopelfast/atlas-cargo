'use strict';

/**
 * Fase 3 — coletor e sugestão FEFO.
 * Banco PostgreSQL temporário, criado e apagado por este arquivo.
 * Não usa atlas_cargo_prd.
 */

const assert = require('assert');
const path = require('path');
const test = require('node:test');
const { Client } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const BANCO_OPERACIONAL = 'atlas_cargo_prd';
const dbName = ('atlas_wms_fase3_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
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
  const erros = [];
  for (const nome of ['postgres', 'template1']) {
    recusarOperacional(nome);
    const client = new Client(cfg(nome));
    try {
      await client.connect();
      return client;
    } catch (e) {
      erros.push(nome + ': ' + e.message);
      try { await client.end(); } catch (_) {}
    }
  }
  throw new Error('Não foi possível abrir um banco administrativo para criar o banco descartável. ' + erros.join(' | '));
}

const DDL = `
CREATE TABLE "WMS_DONO_ESTOQUE" (
  "CD_DONO" INTEGER PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "NOME" VARCHAR(120),
  "MASCARA_CODIGO_PRODUTO" VARCHAR(40)
);
CREATE TABLE "WMS_PRODUTO_DONO" (
  "CD_PRODUTO" INTEGER PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CD_DONO" INTEGER NOT NULL,
  "CODIGO" VARCHAR(128) NOT NULL,
  "NOME" VARCHAR(200),
  "UNIDADE" VARCHAR(10),
  "CODIGO_BARRAS" VARCHAR(32),
  "TIPO_ARMAZENAGEM" VARCHAR(20),
  "FG_CONTROLA_LOTE" CHAR(1) DEFAULT 'N',
  "FG_CONTROLA_VALIDADE" CHAR(1) DEFAULT 'N',
  "FGACTIVE" CHAR(1) DEFAULT 'S'
);
CREATE TABLE "WMS_PRODUTO_OPERACIONAL" (
  "CD_OPERACIONAL" SERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CD_DONO" INTEGER NOT NULL,
  "CD_PRODUTO" INTEGER NOT NULL,
  "CODIGO_OPERACIONAL" VARCHAR(128) NOT NULL,
  "CODIGO_ESTOQUE" VARCHAR(128) NOT NULL,
  "UNIDADE" VARCHAR(10),
  "FATOR_CONVERSAO" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "INDICE_ARRED" NUMERIC(18, 6),
  "FGACTIVE" CHAR(1) NOT NULL DEFAULT 'S'
);
CREATE TABLE "WMS_DEPARA_PRODUTO" (
  "CD_DEPARA" SERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CD_DONO" INTEGER NOT NULL,
  "CODIGO_EXTERNO" VARCHAR(64) NOT NULL,
  "CODIGO_INTERNO" VARCHAR(128) NOT NULL,
  "FATOR_CONVERSAO" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "FGACTIVE" CHAR(1) NOT NULL DEFAULT 'S'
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
CREATE TABLE "WMS_RESERVA_ESTOQUE_OPL" (
  "CD_RESERVA" SERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CD_DONO" INTEGER NOT NULL,
  "CD_PRODUTO" INTEGER NOT NULL,
  "QTD_RESERVADA" NUMERIC(18, 6) NOT NULL
);
CREATE TABLE "WMS_INVENTARIO_SALDO_LOTE" (
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CD_DONO" INTEGER,
  "CD_PRODUTO" INTEGER,
  "LOTE" VARCHAR(60),
  "VALIDADE" DATE,
  "QTD" NUMERIC
);
CREATE TABLE "WMS_TRANSFERENCIA_DONO" (
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CD_DONO_DESTINO" INTEGER,
  "CD_PRODUTO_DESTINO" INTEGER,
  "LOTE" VARCHAR(60),
  "VALIDADE" DATE,
  "QTD" NUMERIC,
  "ST_TRANSFERENCIA" VARCHAR(20)
);
`;

let pool;
let coletor;
let fefo;
let cob;
let resolver;
let bancoCriado = false;
let seqChave = 3000;

function chave44() {
  seqChave += 1;
  return String(seqChave).padStart(44, '0');
}

test.before(async () => {
  recusarOperacional(dbName);
  const admin = await conectarAdmin();
  try {
    const existe = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (existe.rowCount) throw new Error('Nome de banco temporário colidiu: ' + dbName);
    await admin.query('CREATE DATABASE ' + dbName);
    bancoCriado = true;
  } finally {
    await admin.end();
  }

  const ddl = new Client(cfg(dbName));
  await ddl.connect();
  try {
    if (String(ddl.database).toLowerCase() === BANCO_OPERACIONAL) {
      throw new Error('Recusa: DDL no banco operacional.');
    }
    await ddl.query(DDL);
  } finally {
    await ddl.end();
  }

  process.env.DB_DATABASE = dbName;
  recusarOperacional(process.env.DB_DATABASE);
  pool = require('../../config/db').pool;
  if (String(pool.options.database).toLowerCase() === BANCO_OPERACIONAL) {
    throw new Error('Recusa: pool ligado em atlas_cargo_prd.');
  }
  assert.strictEqual(pool.options.database, dbName);
  const quem = await pool.query('SELECT current_database() AS d');
  assert.notStrictEqual(String(quem.rows[0].d).toLowerCase(), BANCO_OPERACIONAL);
  assert.strictEqual(String(quem.rows[0].d), dbName);
  coletor = require('../../services/wms-coletor-codigo.service');
  fefo = require('../../services/wms-fefo-sugestao.service');
  cob = require('../../services/wms-opl-cobertura-estoque.service');
  resolver = require('../../services/wms-resolver-codigo-estoque.service');
});

test.after(async () => {
  if (pool) {
    try { await pool.end(); } catch (_) {}
  }
  if (!bancoCriado) return;
  const admin = await conectarAdmin();
  try {
    recusarOperacional(dbName);
    try {
      await admin.query('DROP DATABASE IF EXISTS ' + dbName + ' WITH (FORCE)');
    } catch (_) {
      await admin.query('DROP DATABASE IF EXISTS ' + dbName);
    }
  } finally {
    await admin.end();
  }
});

async function dono(cd, tenant, nome) {
  await pool.query(
    `INSERT INTO "WMS_DONO_ESTOQUE" ("CD_DONO", "TENANT_ID", "NOME") VALUES ($1, $2, $3)`,
    [cd, tenant, nome]
  );
}

async function produto(cd, tenant, cdDono, codigo, extras) {
  const ex = extras || {};
  await pool.query(
    `INSERT INTO "WMS_PRODUTO_DONO"
      ("CD_PRODUTO", "TENANT_ID", "CD_DONO", "CODIGO", "NOME", "UNIDADE", "CODIGO_BARRAS", "FGACTIVE")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [cd, tenant, cdDono, codigo, ex.nome || 'Produto ' + codigo, ex.unidade || null, ex.barras || null, ex.ativo || 'S']
  );
}

async function nfe(tenant, cdDono, st, conferencia) {
  const r = await pool.query(
    `INSERT INTO "WMS_NFE_ENTRADA"
      ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "NUMERO_NF", "ST_RECEBIMENTO", "CONFERENCIA_JSON")
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     RETURNING "CD_NFE"`,
    [tenant, cdDono, chave44(), String(seqChave), st, JSON.stringify(conferencia)]
  );
  return r.rows[0].CD_NFE;
}

async function saldoOficial(tenant, cdDono, cdProduto) {
  const map = await cob.saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos(tenant, cdDono, pool);
  return Number(map.get(Number(cdProduto)) || 0);
}

test('código de barras, código digitado e de-para respeitam tenant e dono', async () => {
  await dono(1, 'tenant-a', 'Dono A');
  await dono(2, 'tenant-a', 'Dono B');
  await dono(4, 'tenant-b', 'Dono outro tenant');
  await produto(10, 'tenant-a', 1, 'SKU-A', { barras: '789100', nome: 'Arroz', unidade: 'CX' });
  await produto(11, 'tenant-a', 2, 'SKU-B', { barras: '789100', nome: 'Feijao' });
  await produto(12, 'tenant-b', 4, 'SKU-C', { barras: '789100', nome: 'Outro' });
  await produto(13, 'tenant-a', 1, 'SKU-INATIVO', { barras: '789999', ativo: 'N' });
  await pool.query(
    `INSERT INTO "WMS_DEPARA_PRODUTO"
      ("TENANT_ID", "CD_DONO", "CODIGO_EXTERNO", "CODIGO_INTERNO", "FATOR_CONVERSAO")
     VALUES ('tenant-a', 1, 'FORN-1', 'SKU-A', 2)`
  );
  await pool.query(
    `INSERT INTO "WMS_PRODUTO_OPERACIONAL"
      ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "CODIGO_OPERACIONAL", "CODIGO_ESTOQUE", "FATOR_CONVERSAO")
     VALUES ('tenant-a', 1, 10, 'OL-9', 'SKU-A', 1)`
  );
  const antesMov = await pool.query(
    `SELECT COUNT(*)::int AS c FROM "WMS_MOVIMENTO_ESTOQUE" WHERE "CD_PRODUTO" IN (10, 11, 12, 13, 14, 15)`
  );

  const barra = await coletor.resolverCodigoColetor(pool, 'tenant-a', 1, '789100');
  assert.strictEqual(barra.status, 200);
  assert.strictEqual(barra.body.origem, 'CODIGO_BARRAS');
  assert.strictEqual(barra.body.cdProduto, 10);
  assert.strictEqual(barra.body.codigoEstoque, 'SKU-A');
  assert.strictEqual(barra.body.codigoBarras, '789100');
  assert.strictEqual(barra.body.nome, 'Arroz');
  assert.strictEqual(barra.body.unidade, 'CX');
  assert.strictEqual(barra.body.qtdDisponivel, 0);
  assert.ok(barra.body.codigosRelacionados.includes('OL-9'));
  assert.strictEqual(barra.body.fatorConversao, null);

  const outroTenant = await coletor.resolverCodigoColetor(pool, 'tenant-b', 4, '789100');
  assert.strictEqual(outroTenant.status, 200);
  assert.strictEqual(outroTenant.body.cdProduto, 12);
  assert.strictEqual(outroTenant.body.codigoEstoque, 'SKU-C');

  const outroDono = await coletor.resolverCodigoColetor(pool, 'tenant-a', 2, '789100');
  assert.strictEqual(outroDono.body.cdProduto, 11);

  const digitado = await coletor.resolverCodigoColetor(pool, 'tenant-a', 1, 'SKU-A');
  assert.strictEqual(digitado.status, 200);
  assert.strictEqual(digitado.body.origem, 'ESTOQUE_DIRETO');
  assert.strictEqual(digitado.body.cdProduto, 10);
  const direto = await resolver.resolverProdutoEstoque(pool, 'tenant-a', 1, 'SKU-A', {});
  assert.strictEqual(direto.cdProduto, 10);
  assert.strictEqual(direto.origem, 'ESTOQUE_DIRETO');

  const depara = await coletor.resolverCodigoColetor(pool, 'tenant-a', 1, 'FORN-1');
  assert.strictEqual(depara.status, 200);
  assert.strictEqual(depara.body.origem, 'DEPARA_EXTERNO');
  assert.strictEqual(depara.body.codigoEstoque, 'SKU-A');
  assert.strictEqual(depara.body.fatorConversao, 2);

  const ol = await coletor.resolverCodigoColetor(pool, 'tenant-a', 1, 'OL-9');
  assert.strictEqual(ol.status, 200);
  assert.strictEqual(ol.body.cdProduto, 10);
  assert.strictEqual(ol.body.origem, 'OPERACIONAL');

  const inativo = await coletor.resolverCodigoColetor(pool, 'tenant-a', 1, '789999');
  assert.strictEqual(inativo.status, 404);

  const desconhecido = await coletor.resolverCodigoColetor(pool, 'tenant-a', 1, 'SEM-CADASTRO');
  assert.strictEqual(desconhecido.status, 404);
  assert.ok(desconhecido.body.error.includes('Nada foi gravado'));

  await produto(14, 'tenant-a', 1, 'SKU-D', { barras: '789200' });
  await produto(15, 'tenant-a', 1, 'SKU-E', { barras: '789200' });
  const ambiguo = await coletor.resolverCodigoColetor(pool, 'tenant-a', 1, '789200');
  assert.strictEqual(ambiguo.status, 409);
  assert.strictEqual(ambiguo.body.ambiguo, true);

  const depoisMov = await pool.query(
    `SELECT COUNT(*)::int AS c FROM "WMS_MOVIMENTO_ESTOQUE" WHERE "CD_PRODUTO" IN (10, 11, 12, 13, 14, 15)`
  );
  const nfDono = await pool.query(
    `SELECT COUNT(*)::int AS c FROM "WMS_NFE_ENTRADA" WHERE "TENANT_ID" = 'tenant-a' AND "CD_DONO" = 1`
  );
  assert.strictEqual(antesMov.rows[0].c, 0);
  assert.strictEqual(depoisMov.rows[0].c, 0);
  assert.strictEqual(nfDono.rows[0].c, 0);
});

test('sugestão FEFO lê o lote do SKU e não altera saldo, NF nem movimento', async () => {
  await dono(3, 'tenant-a', 'Dono FEFO');
  await produto(30, 'tenant-a', 3, 'SKU-FEFO', { nome: 'Leite' });
  await dono(5, 'tenant-b', 'Dono alheio');
  await produto(31, 'tenant-b', 5, 'SKU-ALHEIO', { nome: 'Alheio' });
  const conferencia = [
    { cdProduto: '30', qtdConvertida: '5', lote: 'CURTO', validade: '2027-01-15' },
    { cdProduto: '30', qtdConvertida: '5', lote: 'LONGO', validade: '2027-08-01' },
  ];
  const cdNfe = await nfe('tenant-a', 3, 'ENCERRADA', conferencia);
  await pool.query(
    `INSERT INTO "WMS_MOVIMENTO_ESTOQUE" ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD", "TP_MOVIMENTO")
     VALUES ('tenant-a', 3, 30, -7, 'EXPEDICAO_SAIDA')`
  );
  await nfe('tenant-b', 5, 'ENCERRADA', [
    { cdProduto: '31', qtdConvertida: '20', lote: 'NAO-VER', validade: '2025-01-01' },
  ]);
  const semLote = await nfe('tenant-a', 3, 'ENCERRADA', [
    { cdProduto: '32', qtdConvertida: '4', lote: '', validade: '2027-05-01' },
  ]);
  await produto(32, 'tenant-a', 3, 'SKU-SEM-LOTE');
  const semValidade = await nfe('tenant-a', 3, 'ENCERRADA', [
    { cdProduto: '33', qtdConvertida: '4', lote: 'SEM-DATA', validade: '' },
  ]);
  await produto(33, 'tenant-a', 3, 'SKU-SEM-VAL');

  const saldoAntes = await saldoOficial('tenant-a', 3, 30);
  assert.strictEqual(saldoAntes, 3);
  const sug = await fefo.sugerirFefoSku('tenant-a', 3, 30);
  assert.strictEqual(sug.confiavel, true);
  assert.strictEqual(sug.validade, '2027-08-01');
  assert.strictEqual(sug.lotes.length, 1);
  assert.strictEqual(sug.lotes[0].lote, 'LONGO');
  assert.strictEqual(sug.lotes[0].ordem, 1);
  assert.strictEqual(sug.lotes[0].qtdEstimada, 3);
  assert.strictEqual(sug.lotes[0].qtdDisponivel, 3);
  assert.ok(sug.lotes[0].qtdDisponivel <= saldoAntes);
  assert.ok(sug.aviso.includes('não movimenta'));
  const lido = await coletor.resolverCodigoColetor(pool, 'tenant-a', 3, 'SKU-FEFO');
  assert.strictEqual(lido.status, 200);
  assert.strictEqual(lido.body.nome, 'Leite');
  assert.strictEqual(lido.body.codigoEstoque, 'SKU-FEFO');
  assert.strictEqual(lido.body.qtdDisponivel, 3);
  assert.strictEqual(JSON.stringify(sug).includes('NAO-VER'), false);
  assert.strictEqual(JSON.stringify(sug).includes('CURTO'), false);

  const saldoDepois = await saldoOficial('tenant-a', 3, 30);
  assert.strictEqual(saldoDepois, saldoAntes);
  const nf = await pool.query(
    `SELECT "ST_RECEBIMENTO", "CONFERENCIA_JSON" FROM "WMS_NFE_ENTRADA" WHERE "CD_NFE" = $1`,
    [cdNfe]
  );
  assert.strictEqual(nf.rows[0].ST_RECEBIMENTO, 'ENCERRADA');
  assert.deepStrictEqual(nf.rows[0].CONFERENCIA_JSON, conferencia);
  const mov = await pool.query(
    `SELECT COUNT(*)::int AS c FROM "WMS_MOVIMENTO_ESTOQUE" WHERE "TENANT_ID" = 'tenant-a' AND "CD_PRODUTO" = 30`
  );
  assert.strictEqual(mov.rows[0].c, 1);
  const reserva = await pool.query('SELECT COUNT(*)::int AS c FROM "WMS_RESERVA_ESTOQUE_OPL"');
  assert.strictEqual(reserva.rows[0].c, 0);

  const alheio = await fefo.sugerirFefoSku('tenant-a', 3, 31);
  assert.strictEqual(alheio.confiavel, false);
  assert.ok(alheio.mensagem.startsWith('Não há sugestão FEFO confiável.'));
  assert.strictEqual(JSON.stringify(alheio).includes('NAO-VER'), false);

  const soValidade = await fefo.sugerirFefoSku('tenant-a', 3, 32);
  assert.strictEqual(soValidade.confiavel, false);
  assert.ok(soValidade.mensagem.includes('sem lote'));
  assert.strictEqual(soValidade.validade, null);
  const nfSemLote = await pool.query(
    `SELECT "CONFERENCIA_JSON" FROM "WMS_NFE_ENTRADA" WHERE "CD_NFE" = $1`,
    [semLote]
  );
  assert.strictEqual(nfSemLote.rows[0].CONFERENCIA_JSON[0].lote, '');

  const soLote = await fefo.sugerirFefoSku('tenant-a', 3, 33);
  assert.strictEqual(soLote.confiavel, true);
  assert.strictEqual(soLote.validade, null);
  assert.strictEqual(soLote.lotes.length, 1);
  assert.strictEqual(soLote.lotes[0].lote, 'SEM-DATA');
  assert.strictEqual(soLote.lotes[0].semValidade, true);
  assert.strictEqual(soLote.lotes[0].ordem, 1);
  assert.ok(soLote.lotes[0].qtdDisponivel <= 4);
  const nfSemVal = await pool.query(
    `SELECT "ST_RECEBIMENTO" FROM "WMS_NFE_ENTRADA" WHERE "CD_NFE" = $1`,
    [semValidade]
  );
  assert.strictEqual(nfSemVal.rows[0].ST_RECEBIMENTO, 'ENCERRADA');

  await produto(34, 'tenant-a', 3, 'SKU-VENC', { nome: 'Vencido' });
  await nfe('tenant-a', 3, 'ENCERRADA', [
    { cdProduto: '34', qtdConvertida: '6', lote: 'VELHO', validade: '2020-05-01' },
  ]);
  const saldoVencAntes = await saldoOficial('tenant-a', 3, 34);
  const vencido = await fefo.sugerirFefoSku('tenant-a', 3, 34);
  assert.strictEqual(vencido.confiavel, false);
  assert.ok(vencido.mensagem.includes('vencidos'));
  assert.strictEqual(JSON.stringify(vencido.lotes).includes('VELHO'), false);
  assert.strictEqual(await saldoOficial('tenant-a', 3, 34), saldoVencAntes);

  await produto(35, 'tenant-a', 3, 'SKU-MISTO', { nome: 'Misto' });
  await nfe('tenant-a', 3, 'ENCERRADA', [
    { cdProduto: '35', qtdConvertida: '4', lote: 'SEM-DATA', validade: '' },
    { cdProduto: '35', qtdConvertida: '4', lote: 'COM-DATA', validade: '2027-04-01' },
  ]);
  const misto = await fefo.sugerirFefoSku('tenant-a', 3, 35);
  assert.deepStrictEqual(
    misto.lotes.map((l) => [l.ordem, l.lote, l.semValidade]),
    [
      [1, 'COM-DATA', false],
      [2, 'SEM-DATA', true],
    ]
  );
  const somaMisto = misto.lotes.reduce((s, l) => s + l.qtdDisponivel, 0);
  assert.ok(somaMisto <= 8);
  assert.strictEqual(misto.lotes[0].validade, '2027-04-01');

  await produto(36, 'tenant-a', 3, 'SKU-CAP', { nome: 'Cap' });
  await nfe('tenant-a', 3, 'ENCERRADA', [
    { cdProduto: '36', qtdConvertida: '5', lote: 'A', validade: '2027-02-01' },
    { cdProduto: '36', qtdConvertida: '5', lote: 'B', validade: '2027-11-01' },
  ]);
  await pool.query(
    `INSERT INTO "WMS_RESERVA_ESTOQUE_OPL" ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD_RESERVADA")
     VALUES ('tenant-a', 3, 36, 6)`
  );
  const reservasAntes = await pool.query('SELECT COUNT(*)::int AS c FROM "WMS_RESERVA_ESTOQUE_OPL"');
  const movAntesCap = await pool.query(
    `SELECT COUNT(*)::int AS c FROM "WMS_MOVIMENTO_ESTOQUE" WHERE "CD_PRODUTO" = 36`
  );
  const limitado = await fefo.sugerirFefoSku('tenant-a', 3, 36);
  const somaLimitada = limitado.lotes.reduce((s, l) => s + Number(l.qtdDisponivel || 0), 0);
  assert.ok(somaLimitada <= 4);
  assert.strictEqual(limitado.lotes[0].lote, 'A');
  const reservasDepois = await pool.query('SELECT COUNT(*)::int AS c FROM "WMS_RESERVA_ESTOQUE_OPL"');
  const movDepoisCap = await pool.query(
    `SELECT COUNT(*)::int AS c FROM "WMS_MOVIMENTO_ESTOQUE" WHERE "CD_PRODUTO" = 36`
  );
  assert.strictEqual(reservasDepois.rows[0].c, reservasAntes.rows[0].c);
  assert.strictEqual(movDepoisCap.rows[0].c, movAntesCap.rows[0].c);
  assert.strictEqual(await saldoOficial('tenant-a', 3, 36), 10);
});
