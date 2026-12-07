'use strict';

/**
 * Fase 2 — classificação de cross-dock na posição.
 * Banco PostgreSQL temporário, criado e apagado por este arquivo.
 * Não usa atlas_cargo_prd.
 */

const assert = require('assert');
const path = require('path');
const test = require('node:test');
const { Client } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const BANCO_OPERACIONAL = 'atlas_cargo_prd';
const dbName = ('atlas_wms_fase2_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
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
  "CODIGO" VARCHAR(40),
  "NOME" VARCHAR(120),
  "TIPO_ARMAZENAGEM" VARCHAR(40)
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
CREATE TABLE "WMS_CARGA_PROGRAMADA" (
  "CD_CARGA" SERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "NM_DESCRICAO" VARCHAR(200),
  "NM_MOTORISTA" VARCHAR(120),
  "PLACA" VARCHAR(10),
  "ST_CARGA" VARCHAR(20) NOT NULL DEFAULT 'RASCUNHO'
);
CREATE TABLE "WMS_EXPEDICAO_CARGA" (
  "CD_CARGA" INTEGER PRIMARY KEY REFERENCES "WMS_CARGA_PROGRAMADA" ("CD_CARGA"),
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "ST_EXPEDICAO" VARCHAR(24) NOT NULL DEFAULT 'PRONTA_EXPEDICAO'
);
CREATE TABLE "WMS_CROSSDOCK_LOTE" (
  "CD_LOTE" SERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL DEFAULT 'default',
  "CODIGO" VARCHAR(40) NOT NULL,
  "NOME" VARCHAR(120),
  "FASE" VARCHAR(20) NOT NULL DEFAULT 'RECEBIMENTO',
  "DH_JANELA_EXPEDICAO" TIMESTAMPTZ,
  "OBSERVACAO" VARCHAR(255),
  "FGACTIVE" CHAR(1) NOT NULL DEFAULT 'S',
  "DH_CRIACAO" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "DH_MAINTENANCE" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "SG_USER" VARCHAR(64),
  "CD_CARGA" INTEGER,
  "FG_EXIGIR_SEQUENCIA" CHAR(1),
  CONSTRAINT "ck_wms_crossdock_lote_fase"
    CHECK ("FASE" IN ('RECEBIMENTO', 'SEPARACAO', 'PRE_EMBARQUE', 'EMBARCADO', 'ENCERRADO'))
);
CREATE UNIQUE INDEX "uk_wms_crossdock_lote_tenant_codigo"
  ON "WMS_CROSSDOCK_LOTE" ("TENANT_ID", "CODIGO");
CREATE TABLE "WMS_CROSSDOCK_LOTE_NFE" (
  "CD_LOTE" INTEGER NOT NULL REFERENCES "WMS_CROSSDOCK_LOTE" ("CD_LOTE") ON DELETE CASCADE,
  "CD_NFE" INTEGER NOT NULL REFERENCES "WMS_NFE_ENTRADA" ("CD_NFE") ON DELETE CASCADE,
  "TENANT_ID" VARCHAR(64) NOT NULL DEFAULT 'default',
  "DH_VINCULO" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "SG_USER" VARCHAR(64),
  "DH_DESVINCULO" TIMESTAMPTZ,
  "SG_USER_DESVINCULO" VARCHAR(64),
  "FG_OCUPA" CHAR(1),
  PRIMARY KEY ("CD_LOTE", "CD_NFE")
);
CREATE TABLE "USUARIOLOGACAO" (
  "ID" serial PRIMARY KEY,
  "SGUSUARIO" varchar(50) NOT NULL,
  "DHAÇÃO" timestamp NOT NULL,
  "TIPOACAO" varchar(50) NOT NULL,
  "MODULO" varchar(100) NULL,
  "DESCRICAO" varchar(500) NULL,
  "DETALHES" text NULL,
  "IDREGISTRO" varchar(50) NULL,
  "TABELA" varchar(100) NULL,
  "IP" varchar(50) NULL,
  "USERAGENT" varchar(500) NULL,
  "DHMAINTENANCE" timestamp NULL,
  "TENANT_ID" varchar(64) NULL
);
`;

let pool;
let svc;
let cob;
let posicao;
let bancoCriado = false;
let seqChave = 1000;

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
  svc = require('../../services/wms-crossdock.service');
  cob = require('../../services/wms-opl-cobertura-estoque.service');
  posicao = require('../../services/wms-relatorio-posicao-estoque.service');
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

let seqCad = 1;

async function dono(cd, tenant, nome) {
  await pool.query(
    `INSERT INTO "WMS_DONO_ESTOQUE" ("CD_DONO", "TENANT_ID", "NOME") VALUES ($1, $2, $3)`,
    [cd, tenant, nome]
  );
}

async function preparar(tenant, nome, codigo) {
  const cdDono = seqCad++;
  const cdProduto = seqCad++;
  await dono(cdDono, tenant, nome);
  await produto(cdProduto, tenant, cdDono, codigo || ('SKU' + cdProduto));
  return { cdDono, cdProduto };
}

async function produto(cd, tenant, cdDono, codigo) {
  await pool.query(
    `INSERT INTO "WMS_PRODUTO_DONO" ("CD_PRODUTO", "TENANT_ID", "CD_DONO", "CODIGO", "NOME")
     VALUES ($1, $2, $3, $4, $5)`,
    [cd, tenant, cdDono, codigo, 'Produto ' + codigo]
  );
}

async function nfe(tenant, cdDono, st, conferencia) {
  const r = await pool.query(
    `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "NUMERO_NF", "ST_RECEBIMENTO", "CONFERENCIA_JSON")
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     RETURNING "CD_NFE"`,
    [tenant, cdDono, chave44(), String(seqChave), st, JSON.stringify(conferencia)]
  );
  return r.rows[0].CD_NFE;
}

function conf(cdProduto, qtd, lote, validade) {
  return [{ cdProduto: String(cdProduto), qtdConvertida: String(qtd), lote: lote || '', validade: validade || '' }];
}

async function saldoOficial(tenant, cdDono, cdProduto) {
  const map = await cob.saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos(tenant, cdDono, pool);
  return Number(map.get(Number(cdProduto)) || 0);
}

async function linhaPosicao(tenant, cdDono, cdProduto, lote) {
  const { linhas } = await posicao.listarPosicaoEstoque(tenant, cdDono);
  return linhas.find((r) =>
    parseInt(r.CD_PRODUTO, 10) === cdProduto &&
    String(r.LOTE || '') === String(lote || '')
  );
}

async function qtdMov(tenant) {
  const r = await pool.query(
    `SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ESTOQUE" WHERE "TENANT_ID" = $1`,
    [tenant]
  );
  return r.rows[0].n;
}

async function qtdExp(tenant) {
  const r = await pool.query(
    `SELECT COUNT(*)::int AS n FROM "WMS_EXPEDICAO_CARGA" WHERE "TENANT_ID" = $1`,
    [tenant]
  );
  return r.rows[0].n;
}

test('classificação de cross-dock na posição, banco descartável', { concurrency: false }, async (t) => {
  const op = 'operador-fase2';

  await t.test('1. NF encerrada sem cross-dock permanece na posição anterior', async () => {
    const tenant = 'f2-sem';
    const { cdDono, cdProduto } = await preparar(tenant, 'Dono Sem', 'SKU-SEM');
    await nfe(tenant, cdDono, 'ENCERRADA', conf(cdProduto, 12, 'L1', '2026-12-01'));
    await pool.query(
      `INSERT INTO "WMS_MOVIMENTO_ESTOQUE" ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD", "TP_MOVIMENTO")
       VALUES ($1, $2, $3, -2, 'BAIXA')`,
      [tenant, cdDono, cdProduto]
    );
    const oficial = await saldoOficial(tenant, cdDono, cdProduto);
    const linha = await linhaPosicao(tenant, cdDono, cdProduto, 'L1');
    assert.strictEqual(oficial, 10);
    assert.ok(linha);
    assert.strictEqual(linha.QTD_ENTRADA, 12);
    assert.strictEqual(linha.QTD_SALDO_SKU, 10);
    assert.strictEqual(linha.QTD_SAIDA_SKU, 2);
    assert.strictEqual(linha.QTD_RESERVA_SKU, 0);
    assert.strictEqual(linha.QTD_DISPONIVEL_SKU, 10);
    assert.strictEqual(linha.QTD_CROSSDOCK, 0);
    assert.strictEqual(linha.QTD_CROSSDOCK_SKU, 0);
    assert.strictEqual(linha.CROSSDOCK_LOTES, '');
    assert.strictEqual(linha.QTD_EXPEDIDA_SKU, 0);
  });

  await t.test('2 e 12. NF encerrada vinculada entra na classificação e o saldo oficial não muda', async () => {
    const tenant = 'f2-vinculo';
    const { cdDono, cdProduto } = await preparar(tenant, 'Dono V', 'SKU-V');
    const cd = await nfe(tenant, cdDono, 'ENCERRADA', conf(cdProduto, 20, 'L1', '2026-08-01'));
    const antes = await saldoOficial(tenant, cdDono, cdProduto);
    const movAntes = await qtdMov(tenant);
    const lote = await svc.criarLote(tenant, op, { codigo: 'CDK-V' });
    await svc.vincularNfes(tenant, op, lote.CD_LOTE, [cd]);
    const depois = await saldoOficial(tenant, cdDono, cdProduto);
    const linha = await linhaPosicao(tenant, cdDono, cdProduto, 'L1');
    const foto = await pool.query(
      `SELECT "ST_RECEBIMENTO", "CONFERENCIA_JSON"::text AS cj FROM "WMS_NFE_ENTRADA" WHERE "CD_NFE" = $1`,
      [cd]
    );
    assert.strictEqual(antes, 20);
    assert.strictEqual(depois, 20);
    assert.strictEqual(await qtdMov(tenant), movAntes);
    assert.strictEqual(foto.rows[0].ST_RECEBIMENTO, 'ENCERRADA');
    assert.ok(String(foto.rows[0].cj).includes('20'));
    assert.strictEqual(linha.QTD_SALDO_SKU, 20);
    assert.strictEqual(linha.QTD_CROSSDOCK, 20);
    assert.strictEqual(linha.QTD_CROSSDOCK_SKU, 20);
    assert.strictEqual(linha.CROSSDOCK_LOTES, 'CDK-V');
    assert.strictEqual(linha.QTD_DISPONIVEL_SKU, 20);
    assert.strictEqual(linha.QTD_SALDO_SKU + 0, linha.QTD_ENTRADA);
    assert.ok(linha.QTD_CROSSDOCK <= linha.QTD_ENTRADA);
  });

  await t.test('3 e 13. lote encerrado continua identificado e a NF não conta duas vezes', async () => {
    const tenant = 'f2-encerra';
    const { cdDono, cdProduto } = await preparar(tenant, 'Dono E', 'SKU-E');
    const cd = await nfe(tenant, cdDono, 'ENCERRADA', conf(cdProduto, 8, 'L1', '2026-08-01'));
    const a = await svc.criarLote(tenant, op, { codigo: 'CDK-ENC' });
    await svc.vincularNfes(tenant, op, a.CD_LOTE, [cd]);
    await svc.mudarFase(tenant, op, a.CD_LOTE, { fase: 'ENCERRADO' });
    const noEncerrado = await linhaPosicao(tenant, cdDono, cdProduto, 'L1');
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 8);
    assert.strictEqual(noEncerrado.QTD_CROSSDOCK, 8);
    assert.strictEqual(noEncerrado.CROSSDOCK_LOTES, 'CDK-ENC');
    const b = await svc.criarLote(tenant, op, { codigo: 'CDK-NOVO' });
    await svc.vincularNfes(tenant, op, b.CD_LOTE, [cd]);
    const dois = await linhaPosicao(tenant, cdDono, cdProduto, 'L1');
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 8);
    assert.strictEqual(dois.QTD_SALDO_SKU, 8);
    assert.strictEqual(dois.QTD_CROSSDOCK, 8);
    assert.strictEqual(dois.CROSSDOCK_LOTES, 'CDK-ENC, CDK-NOVO');
    assert.strictEqual(await qtdMov(tenant), 0);
  });

  await t.test('4. desvincular tira a classificação e não mexe no saldo', async () => {
    const tenant = 'f2-desv';
    const { cdDono, cdProduto } = await preparar(tenant, 'Dono D', 'SKU-D');
    const cd = await nfe(tenant, cdDono, 'ENCERRADA', conf(cdProduto, 5, 'L1', '2026-08-01'));
    const lote = await svc.criarLote(tenant, op, { codigo: 'CDK-D' });
    await svc.vincularNfes(tenant, op, lote.CD_LOTE, [cd]);
    assert.strictEqual((await linhaPosicao(tenant, cdDono, cdProduto, 'L1')).QTD_CROSSDOCK, 5);
    await svc.desvincularNfes(tenant, op, lote.CD_LOTE, [cd]);
    const linha = await linhaPosicao(tenant, cdDono, cdProduto, 'L1');
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 5);
    assert.strictEqual(linha.QTD_SALDO_SKU, 5);
    assert.strictEqual(linha.QTD_CROSSDOCK, 0);
    assert.strictEqual(linha.CROSSDOCK_LOTES, '');
    assert.strictEqual(await qtdMov(tenant), 0);
    const marca = await pool.query(
      `SELECT "DH_DESVINCULO" FROM "WMS_CROSSDOCK_LOTE_NFE" WHERE "CD_LOTE" = $1 AND "CD_NFE" = $2`,
      [lote.CD_LOTE, cd]
    );
    assert.ok(marca.rows[0].DH_DESVINCULO);
  });

  await t.test('5. mudar a fase não cria movimento nem muda disponível', async () => {
    const tenant = 'f2-fase';
    const { cdDono, cdProduto } = await preparar(tenant, 'Dono F', 'SKU-F');
    const cd = await nfe(tenant, cdDono, 'ENCERRADA', conf(cdProduto, 9, 'L1', '2026-08-01'));
    await pool.query(
      `INSERT INTO "WMS_RESERVA_ESTOQUE_OPL" ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD_RESERVADA")
       VALUES ($1, $2, $3, 3)`,
      [tenant, cdDono, cdProduto]
    );
    const lote = await svc.criarLote(tenant, op, { codigo: 'CDK-F' });
    await svc.vincularNfes(tenant, op, lote.CD_LOTE, [cd]);
    const antes = await linhaPosicao(tenant, cdDono, cdProduto, 'L1');
    await svc.mudarFase(tenant, op, lote.CD_LOTE, { fase: 'SEPARACAO' });
    await svc.mudarFase(tenant, op, lote.CD_LOTE, { fase: 'PRE_EMBARQUE' });
    const depois = await linhaPosicao(tenant, cdDono, cdProduto, 'L1');
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 9);
    assert.strictEqual(depois.QTD_SALDO_SKU, antes.QTD_SALDO_SKU);
    assert.strictEqual(depois.QTD_CROSSDOCK, antes.QTD_CROSSDOCK);
    assert.strictEqual(depois.QTD_RESERVA_SKU, 3);
    assert.strictEqual(depois.QTD_DISPONIVEL_SKU, 6);
    assert.strictEqual(depois.QTD_DISPONIVEL_SKU, antes.QTD_DISPONIVEL_SKU);
    assert.strictEqual(await qtdMov(tenant), 0);
  });

  await t.test('6. associar carga não confirma expedição', async () => {
    const tenant = 'f2-carga';
    const { cdDono, cdProduto } = await preparar(tenant, 'Dono C', 'SKU-C');
    const cd = await nfe(tenant, cdDono, 'ENCERRADA', conf(cdProduto, 7, 'L1', '2026-08-01'));
    const lote = await svc.criarLote(tenant, op, { codigo: 'CDK-C' });
    await svc.vincularNfes(tenant, op, lote.CD_LOTE, [cd]);
    const carga = await pool.query(
      `INSERT INTO "WMS_CARGA_PROGRAMADA" ("TENANT_ID", "NM_DESCRICAO", "ST_CARGA")
       VALUES ($1, 'Carga teste', 'RASCUNHO') RETURNING "CD_CARGA"`,
      [tenant]
    );
    await svc.associarCarga(tenant, op, lote.CD_LOTE, { cdCarga: carga.rows[0].CD_CARGA });
    const linha = await linhaPosicao(tenant, cdDono, cdProduto, 'L1');
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 7);
    assert.strictEqual(linha.QTD_SALDO_SKU, 7);
    assert.strictEqual(linha.QTD_CROSSDOCK, 7);
    assert.strictEqual(linha.QTD_EXPEDIDA_SKU, 0);
    assert.strictEqual(await qtdMov(tenant), 0);
    assert.strictEqual(await qtdExp(tenant), 0);
    const st = await pool.query(
      `SELECT "ST_CARGA" FROM "WMS_CARGA_PROGRAMADA" WHERE "CD_CARGA" = $1`,
      [carga.rows[0].CD_CARGA]
    );
    assert.strictEqual(st.rows[0].ST_CARGA, 'RASCUNHO');
  });

  await t.test('7. reserva reduz o disponível e o cross-dock não reduz de novo', async () => {
    const tenant = 'f2-res';
    const { cdDono, cdProduto } = await preparar(tenant, 'Dono R', 'SKU-R');
    const cd = await nfe(tenant, cdDono, 'ENCERRADA', conf(cdProduto, 10, 'L1', '2026-08-01'));
    const lote = await svc.criarLote(tenant, op, { codigo: 'CDK-R' });
    await svc.vincularNfes(tenant, op, lote.CD_LOTE, [cd]);
    await pool.query(
      `INSERT INTO "WMS_RESERVA_ESTOQUE_OPL" ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD_RESERVADA")
       VALUES ($1, $2, $3, 4)`,
      [tenant, cdDono, cdProduto]
    );
    const linha = await linhaPosicao(tenant, cdDono, cdProduto, 'L1');
    assert.strictEqual(linha.QTD_SALDO_SKU, 10);
    assert.strictEqual(linha.QTD_CROSSDOCK, 10);
    assert.strictEqual(linha.QTD_RESERVA_SKU, 4);
    assert.strictEqual(linha.QTD_DISPONIVEL_SKU, 6);
    assert.notStrictEqual(linha.QTD_DISPONIVEL_SKU, 10 - 4 - 10);
  });

  await t.test('8. sem reserva o disponível é o saldo', async () => {
    const tenant = 'f2-sres';
    const { cdDono, cdProduto } = await preparar(tenant, 'Dono SR', 'SKU-SR');
    const cd = await nfe(tenant, cdDono, 'ENCERRADA', conf(cdProduto, 6, 'L1', '2026-08-01'));
    const lote = await svc.criarLote(tenant, op, { codigo: 'CDK-SR' });
    await svc.vincularNfes(tenant, op, lote.CD_LOTE, [cd]);
    const linha = await linhaPosicao(tenant, cdDono, cdProduto, 'L1');
    assert.strictEqual(linha.QTD_RESERVA_SKU, 0);
    assert.strictEqual(linha.QTD_DISPONIVEL_SKU, linha.QTD_SALDO_SKU);
    assert.strictEqual(linha.QTD_CROSSDOCK, 6);
  });

  await t.test('9. dois proprietários não compartilham quantidade nem lote', async () => {
    const tenant = 'f2-donos';
    const umCad = await preparar(tenant, 'Dono Um', 'SKU-1');
    const doisCad = await preparar(tenant, 'Dono Dois', 'SKU-2');
    const a = await nfe(tenant, umCad.cdDono, 'ENCERRADA', conf(umCad.cdProduto, 3, 'L1', '2026-08-01'));
    const b = await nfe(tenant, doisCad.cdDono, 'ENCERRADA', conf(doisCad.cdProduto, 11, 'L9', '2026-09-01'));
    const la = await svc.criarLote(tenant, op, { codigo: 'CDK-D1' });
    const lb = await svc.criarLote(tenant, op, { codigo: 'CDK-D2' });
    await svc.vincularNfes(tenant, op, la.CD_LOTE, [a]);
    await svc.vincularNfes(tenant, op, lb.CD_LOTE, [b]);
    const um = await linhaPosicao(tenant, umCad.cdDono, umCad.cdProduto, 'L1');
    const dois = await linhaPosicao(tenant, doisCad.cdDono, doisCad.cdProduto, 'L9');
    const tudo = await posicao.listarPosicaoEstoque(tenant, null);
    assert.strictEqual(um.QTD_CROSSDOCK, 3);
    assert.strictEqual(um.CROSSDOCK_LOTES, 'CDK-D1');
    assert.strictEqual(dois.QTD_CROSSDOCK, 11);
    assert.strictEqual(dois.CROSSDOCK_LOTES, 'CDK-D2');
    assert.strictEqual(await saldoOficial(tenant, umCad.cdDono, umCad.cdProduto), 3);
    assert.strictEqual(await saldoOficial(tenant, doisCad.cdDono, doisCad.cdProduto), 11);
    const soUm = tudo.linhas.filter((r) => parseInt(r.CD_DONO, 10) === umCad.cdDono);
    assert.ok(soUm.every((r) => r.CROSSDOCK_LOTES_SKU === 'CDK-D1' || r.QTD_CROSSDOCK_SKU === 0));
    assert.ok(!soUm.some((r) => String(r.CROSSDOCK_LOTES_SKU).includes('CDK-D2')));
  });

  await t.test('10. outro tenant não aparece na consulta', async () => {
    const tenant = 'f2-ta';
    const outro = 'f2-tb';
    const cadA = await preparar(tenant, 'Dono A', 'SKU-A');
    const cadB = await preparar(outro, 'Dono B', 'SKU-B');
    const a = await nfe(tenant, cadA.cdDono, 'ENCERRADA', conf(cadA.cdProduto, 4, 'L1', '2026-08-01'));
    const b = await nfe(outro, cadB.cdDono, 'ENCERRADA', conf(cadB.cdProduto, 40, 'L1', '2026-08-01'));
    const la = await svc.criarLote(tenant, op, { codigo: 'CDK-TA' });
    const lb = await svc.criarLote(outro, op, { codigo: 'CDK-TB' });
    await svc.vincularNfes(tenant, op, la.CD_LOTE, [a]);
    await svc.vincularNfes(outro, op, lb.CD_LOTE, [b]);
    const linha = await linhaPosicao(tenant, cadA.cdDono, cadA.cdProduto, 'L1');
    const lista = await posicao.listarPosicaoEstoque(tenant, null);
    assert.strictEqual(linha.QTD_CROSSDOCK, 4);
    assert.strictEqual(linha.CROSSDOCK_LOTES, 'CDK-TA');
    assert.ok(lista.linhas.every((r) => !String(r.CROSSDOCK_LOTES_SKU || '').includes('CDK-TB')));
    assert.ok(lista.linhas.every((r) => Number(r.QTD_CROSSDOCK_SKU) !== 40));
    assert.strictEqual(await saldoOficial(tenant, cadA.cdDono, cadA.cdProduto), 4);
    assert.strictEqual(await saldoOficial(outro, cadB.cdDono, cadB.cdProduto), 40);
  });

  await t.test('11. o mesmo SKU em lotes diferentes não soma a quantidade duas vezes', async () => {
    const tenant = 'f2-lotes';
    const { cdDono, cdProduto } = await preparar(tenant, 'Dono L', 'SKU-L');
    const a = await nfe(tenant, cdDono, 'ENCERRADA', conf(cdProduto, 2, 'AAA', '2026-01-01'));
    const b = await nfe(tenant, cdDono, 'ENCERRADA', conf(cdProduto, 5, 'BBB', '2026-06-01'));
    const la = await svc.criarLote(tenant, op, { codigo: 'CDK-AAA' });
    const lb = await svc.criarLote(tenant, op, { codigo: 'CDK-BBB' });
    await svc.vincularNfes(tenant, op, la.CD_LOTE, [a]);
    await svc.vincularNfes(tenant, op, lb.CD_LOTE, [b]);
    const laLinha = await linhaPosicao(tenant, cdDono, cdProduto, 'AAA');
    const lbLinha = await linhaPosicao(tenant, cdDono, cdProduto, 'BBB');
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 7);
    assert.strictEqual(laLinha.QTD_SALDO_SKU, 7);
    assert.strictEqual(lbLinha.QTD_SALDO_SKU, 7);
    assert.strictEqual(laLinha.QTD_CROSSDOCK, 2);
    assert.strictEqual(laLinha.CROSSDOCK_LOTES, 'CDK-AAA');
    assert.strictEqual(lbLinha.QTD_CROSSDOCK, 5);
    assert.strictEqual(lbLinha.CROSSDOCK_LOTES, 'CDK-BBB');
    assert.strictEqual(laLinha.QTD_CROSSDOCK_SKU, 7);
    assert.strictEqual(laLinha.QTD_CROSSDOCK + lbLinha.QTD_CROSSDOCK, laLinha.QTD_CROSSDOCK_SKU);
  });

  await t.test('expedição registrada aparece à parte e não aumenta o cross-dock', async () => {
    const tenant = 'f2-exp';
    const { cdDono, cdProduto } = await preparar(tenant, 'Dono X', 'SKU-X');
    const cd = await nfe(tenant, cdDono, 'ENCERRADA', conf(cdProduto, 10, 'L1', '2026-08-01'));
    const lote = await svc.criarLote(tenant, op, { codigo: 'CDK-X' });
    await svc.vincularNfes(tenant, op, lote.CD_LOTE, [cd]);
    await pool.query(
      `INSERT INTO "WMS_MOVIMENTO_ESTOQUE" ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD", "TP_MOVIMENTO")
       VALUES ($1, $2, $3, -4, 'EXPEDICAO_SAIDA'), ($1, $2, $3, 1, 'EXPEDICAO_ESTORNO')`,
      [tenant, cdDono, cdProduto]
    );
    const linha = await linhaPosicao(tenant, cdDono, cdProduto, 'L1');
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 7);
    assert.strictEqual(linha.QTD_SALDO_SKU, 7);
    assert.strictEqual(linha.QTD_SAIDA_SKU, 3);
    assert.strictEqual(linha.QTD_EXPEDIDA_SKU, 3);
    assert.strictEqual(linha.QTD_CROSSDOCK, 10);
    assert.strictEqual(linha.QTD_ENTRADA, 10);
  });

  await t.test('NF aberta vinculada não cria saldo nem classificação', async () => {
    const tenant = 'f2-aberta';
    const { cdDono, cdProduto } = await preparar(tenant, 'Dono Ab', 'SKU-AB');
    const cd = await nfe(tenant, cdDono, 'ABERTA', conf(cdProduto, 15, 'L1', '2026-08-01'));
    const lote = await svc.criarLote(tenant, op, { codigo: 'CDK-AB' });
    await svc.vincularNfes(tenant, op, lote.CD_LOTE, [cd]);
    const { linhas } = await posicao.listarPosicaoEstoque(tenant, cdDono);
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 0);
    assert.strictEqual(linhas.length, 0);
  });
});
