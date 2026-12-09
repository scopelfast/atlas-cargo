'use strict';

/**
 * Fase 1 — banco PostgreSQL temporário, criado e apagado por este arquivo.
 * Não usa atlas_cargo_prd. Se não for possível criar o banco, o teste falha
 * sem escrever no banco operacional.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const { Client } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const BANCO_OPERACIONAL = 'atlas_cargo_prd';
const dbName = ('atlas_wms_fase1_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
  .replace(/[^a-z0-9_]/g, '');
const scriptFase1 = fs.readFileSync(
  path.join(__dirname, '..', '..', 'scripts', 'adicionar_wms_crossdock_fase1_postgres.sql'),
  'utf8'
);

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
  "QTD" NUMERIC(18, 6) NOT NULL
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
  "ST_EXPEDICAO" VARCHAR(24) NOT NULL DEFAULT 'PRONTA_EXPEDICAO',
  "NM_MOTORISTA" VARCHAR(120),
  "PLACA" VARCHAR(10)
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
let bancoCriado = false;

function chave44(n) {
  return String(n).padStart(44, '0');
}

async function aplicarScript() {
  recusarOperacional(dbName);
  const c = new Client(cfg(dbName));
  await c.connect();
  try {
    if (String(c.database).toLowerCase() === BANCO_OPERACIONAL) {
      throw new Error('Recusa: script no banco operacional.');
    }
    await c.query(scriptFase1);
  } finally {
    await c.end();
  }
}

async function indiceExiste() {
  const r = await pool.query(
    `SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uk_wms_crossdock_nfe_lote_aberto'`
  );
  return r.rowCount > 0;
}

async function rejeita(promise, status) {
  try {
    await promise;
  } catch (e) {
    assert.strictEqual(e.status, status, e && e.message);
    return e;
  }
  assert.fail('a operação deveria ter sido recusada');
}

async function novaNfe(tenant, cdDono, n, st, conferencia) {
  const r = await pool.query(
    `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "NUMERO_NF", "ST_RECEBIMENTO", "CONFERENCIA_JSON")
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     RETURNING "CD_NFE"`,
    [tenant, cdDono, chave44(n), String(n), st || 'ABERTA', conferencia == null ? null : JSON.stringify(conferencia)]
  );
  return r.rows[0].CD_NFE;
}

async function fotoNfe(cd) {
  const r = await pool.query(
    `SELECT "ST_RECEBIMENTO", "CONFERENCIA_JSON"::text AS cj FROM "WMS_NFE_ENTRADA" WHERE "CD_NFE" = $1::integer`,
    [cd]
  );
  return r.rows[0];
}

async function fotoCarga(cd) {
  const c = await pool.query(
    `SELECT "CD_CARGA", "TENANT_ID", "ST_CARGA", "NM_DESCRICAO", "NM_MOTORISTA", "PLACA"
       FROM "WMS_CARGA_PROGRAMADA" WHERE "CD_CARGA" = $1::integer`,
    [cd]
  );
  const e = await pool.query(
    `SELECT "CD_CARGA", "TENANT_ID", "ST_EXPEDICAO", "NM_MOTORISTA", "PLACA"
       FROM "WMS_EXPEDICAO_CARGA" WHERE "CD_CARGA" = $1::integer`,
    [cd]
  );
  return { carga: c.rows[0], expedicao: e.rows[0] || null };
}

async function saldo(tenant, cdDono, cdProduto) {
  const map = await cob.saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos(tenant, cdDono, pool);
  return Number(map.get(Number(cdProduto)) || 0);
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

test('crossdock fase 1 no banco descartável', async (t) => {
  const tenant = 'fase1-a';
  const outro = 'fase1-b';
  const dupTenant = 'fase1-dup';
  const op = 'operador-fase1';

  await t.test('duplicidade antiga impede o índice e a aplicação recusa vínculo novo', async () => {
    const nfe = await novaNfe(dupTenant, 1, 9001, 'ABERTA', null);
    const l1 = await pool.query(
      `INSERT INTO "WMS_CROSSDOCK_LOTE" ("TENANT_ID", "CODIGO", "SG_USER") VALUES ($1, 'DUP-1', $2) RETURNING "CD_LOTE"`,
      [dupTenant, op]
    );
    const l2 = await pool.query(
      `INSERT INTO "WMS_CROSSDOCK_LOTE" ("TENANT_ID", "CODIGO", "SG_USER") VALUES ($1, 'DUP-2', $2) RETURNING "CD_LOTE"`,
      [dupTenant, op]
    );
    await pool.query(
      `INSERT INTO "WMS_CROSSDOCK_LOTE_NFE" ("CD_LOTE", "CD_NFE", "TENANT_ID", "SG_USER") VALUES ($1, $3, $4, $5), ($2, $3, $4, $5)`,
      [l1.rows[0].CD_LOTE, l2.rows[0].CD_LOTE, nfe, dupTenant, op]
    );
    await aplicarScript();
    assert.strictEqual(await indiceExiste(), false);
    const ainda = await pool.query(
      `SELECT COUNT(*)::int AS n FROM "WMS_CROSSDOCK_LOTE_NFE" WHERE "TENANT_ID" = $1 AND "CD_NFE" = $2`,
      [dupTenant, nfe]
    );
    assert.strictEqual(ainda.rows[0].n, 2);
    const nfeAinda = await pool.query(`SELECT COUNT(*)::int AS n FROM "WMS_NFE_ENTRADA" WHERE "CD_NFE" = $1`, [nfe]);
    assert.strictEqual(nfeAinda.rows[0].n, 1);

    const l3 = await svc.criarLote(dupTenant, op, { codigo: 'DUP-3' });
    const erro = await rejeita(svc.vincularNfes(dupTenant, op, l3.CD_LOTE, [nfe]), 409);
    assert.ok(erro.message.includes('DUP-1') || erro.message.includes('DUP-2'));

    await svc.desvincularNfes(dupTenant, op, l2.rows[0].CD_LOTE, [nfe]);
    const foto = await fotoNfe(nfe);
    assert.strictEqual(foto.ST_RECEBIMENTO, 'ABERTA');
    await aplicarScript();
    assert.strictEqual(await indiceExiste(), true);
    const log = await pool.query(
      `SELECT "TIPOACAO", "MODULO", "TABELA", "TENANT_ID" FROM "USUARIOLOGACAO" WHERE "TABELA" = 'WMS_CROSSDOCK_LOTE_NFE'`
    );
    assert.ok(log.rows.length >= 1);
    assert.strictEqual(log.rows[0].TIPOACAO, 'Alteração');
    assert.strictEqual(log.rows[0].MODULO, 'estoque-recebimento');
    assert.strictEqual(String(log.rows[0].TENANT_ID), dupTenant);
    const marca = await pool.query(
      `SELECT "DH_DESVINCULO", "SG_USER_DESVINCULO", "FG_OCUPA"
         FROM "WMS_CROSSDOCK_LOTE_NFE" WHERE "CD_LOTE" = $1 AND "CD_NFE" = $2`,
      [l2.rows[0].CD_LOTE, nfe]
    );
    assert.ok(marca.rows[0].DH_DESVINCULO);
    assert.strictEqual(String(marca.rows[0].SG_USER_DESVINCULO).trim(), op);
    assert.strictEqual(String(marca.rows[0].FG_OCUPA).trim(), 'N');
    await rejeita(svc.vincularNfes(dupTenant, op, l3.CD_LOTE, [nfe]), 409);
  });

  await t.test('criação, listagem e lote sem carga', async () => {
    const livre = await svc.criarLote(tenant, op, { codigo: 'CDK-LIVRE', nome: 'Sem carga' });
    assert.strictEqual(livre.FASE, 'RECEBIMENTO');
    assert.strictEqual(livre.CD_CARGA, null);
    assert.ok(livre.FG_EXIGIR_SEQUENCIA == null || String(livre.FG_EXIGIR_SEQUENCIA).trim() === '');
    const lista = await svc.listarLotes(tenant, { codigo: 'LIVRE' });
    assert.strictEqual(lista.length, 1);
    assert.strictEqual(parseInt(lista[0].CD_LOTE, 10), parseInt(livre.CD_LOTE, 10));
    assert.strictEqual(lista[0].Q_NFES, 0);
    assert.strictEqual(lista[0].CD_CARGA, null);
    const porFase = await svc.listarLotes(tenant, { fase: 'SEPARACAO', codigo: 'LIVRE' });
    assert.strictEqual(porFase.length, 0);
    const outroTenant = await svc.listarLotes(outro, { codigo: 'LIVRE' });
    assert.strictEqual(outroTenant.length, 0);
    await rejeita(svc.criarLote(tenant, op, { codigo: 'CDK-LIVRE' }), 409);
  });

  await t.test('vínculo por chave e por CD_NFE, desvínculo e saldo intacto', async () => {
    const dono = 7;
    const prod = 70;
    const confA = [{ cdProduto: prod, qtdConvertida: '10' }];
    const confB = [{ cdProduto: prod, qtdConvertida: '3' }];
    const cdChave = await novaNfe(tenant, dono, 9101, 'ENCERRADA', confA);
    const cdId = await novaNfe(tenant, dono, 9102, 'ENCERRADA', confB);
    const antesA = await fotoNfe(cdChave);
    const antesB = await fotoNfe(cdId);
    assert.strictEqual(await saldo(tenant, dono, prod), 13);

    const lote = await svc.criarLote(tenant, op, { codigo: 'CDK-NF' });
    const porChave = await svc.vincularNfes(tenant, op, lote.CD_LOTE, ['NFe' + chave44(9101)]);
    assert.strictEqual(porChave.vinculados, 1);
    const porId = await svc.vincularNfes(tenant, op, lote.CD_LOTE, [String(cdId)]);
    assert.strictEqual(porId.vinculados, 1);
    await rejeita(svc.vincularNfes(tenant, op, lote.CD_LOTE, [cdChave]), 409);

    const nfs = await svc.listarNfesLote(tenant, lote.CD_LOTE);
    assert.strictEqual(nfs.length, 2);
    assert.strictEqual(await saldo(tenant, dono, prod), 13);
    assert.deepStrictEqual(await fotoNfe(cdChave), antesA);
    assert.deepStrictEqual(await fotoNfe(cdId), antesB);
    const mov = await pool.query(`SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ESTOQUE"`);
    assert.strictEqual(mov.rows[0].n, 0);

    const sai = await svc.desvincularNfes(tenant, op, lote.CD_LOTE, [cdChave]);
    assert.strictEqual(sai.desvinculados, 1);
    const restaram = await svc.listarNfesLote(tenant, lote.CD_LOTE);
    assert.strictEqual(restaram.length, 1);
    assert.strictEqual(parseInt(restaram[0].CD_NFE, 10), cdId);
    assert.strictEqual(await saldo(tenant, dono, prod), 13);
    assert.deepStrictEqual(await fotoNfe(cdChave), antesA);
    const nfeCount = await pool.query(`SELECT COUNT(*)::int AS n FROM "WMS_NFE_ENTRADA" WHERE "CD_NFE" = $1`, [cdChave]);
    assert.strictEqual(nfeCount.rows[0].n, 1);

    const relink = await svc.vincularNfes(tenant, op, lote.CD_LOTE, [cdChave]);
    assert.strictEqual(relink.vinculados, 1);
    assert.strictEqual((await svc.listarNfesLote(tenant, lote.CD_LOTE)).length, 2);
    assert.deepStrictEqual(await fotoNfe(cdId), antesB);
    const lista = await svc.listarLotes(tenant, { codigo: 'CDK-NF' });
    assert.strictEqual(lista[0].Q_NFES, 2);
  });

  await t.test('segunda vinculação em lote ativo falha; lote encerrado libera a NF sem apagá-la', async () => {
    const cd = await novaNfe(tenant, 7, 9201, 'ABERTA', null);
    const a = await svc.criarLote(tenant, op, { codigo: 'CDK-A' });
    const b = await svc.criarLote(tenant, op, { codigo: 'CDK-B' });
    await svc.vincularNfes(tenant, op, a.CD_LOTE, [cd]);
    const erro = await rejeita(svc.vincularNfes(tenant, op, b.CD_LOTE, [chave44(9201)]), 409);
    assert.ok(erro.message.includes('CDK-A'));

    const par = await Promise.allSettled([
      svc.vincularNfes(tenant, op, a.CD_LOTE, [cd]),
      svc.criarLote(tenant, op, { codigo: 'CDK-C' }).then((lote) => svc.vincularNfes(tenant, op, lote.CD_LOTE, [cd])),
    ]);
    const falhas = par.filter((item) => item.status === 'rejected');
    assert.ok(falhas.length >= 1);
    const abertos = await pool.query(
      `SELECT COUNT(*)::int AS n
         FROM "WMS_CROSSDOCK_LOTE_NFE" n
         JOIN "WMS_CROSSDOCK_LOTE" l ON l."CD_LOTE" = n."CD_LOTE" AND l."TENANT_ID" = n."TENANT_ID"
        WHERE n."CD_NFE" = $1 AND n."DH_DESVINCULO" IS NULL AND l."FASE" <> 'ENCERRADO' AND l."FGACTIVE" = 'S'`,
      [cd]
    );
    assert.strictEqual(abertos.rows[0].n, 1);

    await svc.mudarFase(tenant, op, a.CD_LOTE, { fase: 'ENCERRADO' });
    const noEncerrado = await svc.listarNfesLote(tenant, a.CD_LOTE);
    assert.strictEqual(noEncerrado.length, 1);
    const ocupou = await svc.vincularNfes(tenant, op, b.CD_LOTE, [cd]);
    assert.strictEqual(ocupou.vinculados, 1);
    assert.strictEqual((await fotoNfe(cd)).ST_RECEBIMENTO, 'ABERTA');
  });

  await t.test('desvínculo bloqueado em EMBARCADO e ENCERRADO', async () => {
    const cd = await novaNfe(tenant, 7, 9301, 'ABERTA', null);
    const lote = await svc.criarLote(tenant, op, { codigo: 'CDK-BLOQ' });
    await svc.vincularNfes(tenant, op, lote.CD_LOTE, [cd]);
    await svc.mudarFase(tenant, op, lote.CD_LOTE, { fase: 'EMBARCADO' });
    await rejeita(svc.desvincularNfes(tenant, op, lote.CD_LOTE, [cd]), 409);
    const ainda = await svc.listarNfesLote(tenant, lote.CD_LOTE);
    assert.strictEqual(ainda.length, 1);
    await svc.mudarFase(tenant, op, lote.CD_LOTE, { fase: 'ENCERRADO' });
    await rejeita(svc.desvincularNfes(tenant, op, lote.CD_LOTE, [cd]), 409);
    assert.strictEqual((await svc.listarNfesLote(tenant, lote.CD_LOTE)).length, 1);
    assert.strictEqual((await fotoNfe(cd)).ST_RECEBIMENTO, 'ABERTA');
  });

  await t.test('carga do mesmo tenant associa sem expedir; carga de outro tenant é recusada; lote sem carga segue', async () => {
    const cargaA = await pool.query(
      `INSERT INTO "WMS_CARGA_PROGRAMADA" ("TENANT_ID", "NM_DESCRICAO", "NM_MOTORISTA", "PLACA", "ST_CARGA")
       VALUES ($1, 'Rota A', 'Ana', 'ABC1D23', 'RASCUNHO') RETURNING "CD_CARGA"`,
      [tenant]
    );
    const cargaLivre = await pool.query(
      `INSERT INTO "WMS_CARGA_PROGRAMADA" ("TENANT_ID", "NM_DESCRICAO", "ST_CARGA")
       VALUES ($1, 'Sem crossdock', 'RASCUNHO') RETURNING "CD_CARGA"`,
      [tenant]
    );
    const cargaOutro = await pool.query(
      `INSERT INTO "WMS_CARGA_PROGRAMADA" ("TENANT_ID", "NM_DESCRICAO", "ST_CARGA")
       VALUES ($1, 'Outro tenant', 'RASCUNHO') RETURNING "CD_CARGA"`,
      [outro]
    );
    const cdA = cargaA.rows[0].CD_CARGA;
    const cdLivre = cargaLivre.rows[0].CD_CARGA;
    const cdOutro = cargaOutro.rows[0].CD_CARGA;
    await pool.query(
      `INSERT INTO "WMS_EXPEDICAO_CARGA" ("CD_CARGA", "TENANT_ID", "ST_EXPEDICAO", "NM_MOTORISTA", "PLACA")
       VALUES ($1, $2, 'PRONTA_EXPEDICAO', 'Ana', 'ABC1D23'), ($3, $2, 'PRONTA_EXPEDICAO', NULL, NULL)`,
      [cdA, tenant, cdLivre]
    );
    const antesA = await fotoCarga(cdA);
    const antesLivre = await fotoCarga(cdLivre);
    const antesOutro = await fotoCarga(cdOutro);
    const qtdAntes = await pool.query(`SELECT COUNT(*)::int AS n FROM "WMS_CARGA_PROGRAMADA"`);

    const sem = await svc.criarLote(tenant, op, { codigo: 'CDK-SEM-CARGA' });
    assert.strictEqual(sem.CD_CARGA, null);
    const com = await svc.criarLote(tenant, op, { codigo: 'CDK-COM-CARGA' });
    const assoc = await svc.associarCarga(tenant, op, com.CD_LOTE, { cdCarga: cdA });
    assert.strictEqual(parseInt(assoc.lote.CD_CARGA, 10), parseInt(cdA, 10));
    assert.strictEqual(assoc.carga.ST_CARGA, 'RASCUNHO');
    const lista = await svc.listarLotes(tenant, { codigo: 'CDK-COM-CARGA' });
    assert.strictEqual(parseInt(lista[0].CD_CARGA, 10), parseInt(cdA, 10));
    assert.strictEqual(lista[0].CARGA_DESCRICAO, 'Rota A');
    assert.strictEqual(lista[0].ST_CARGA, 'RASCUNHO');

    await rejeita(svc.associarCarga(tenant, op, sem.CD_LOTE, { cdCarga: cdOutro }), 404);
    const semDepois = await svc.listarLotes(tenant, { codigo: 'CDK-SEM-CARGA' });
    assert.strictEqual(semDepois[0].CD_CARGA, null);

    const qtdDepois = await pool.query(`SELECT COUNT(*)::int AS n FROM "WMS_CARGA_PROGRAMADA"`);
    assert.strictEqual(qtdDepois.rows[0].n, qtdAntes.rows[0].n);
    assert.deepStrictEqual(await fotoCarga(cdA), antesA);
    assert.deepStrictEqual(await fotoCarga(cdLivre), antesLivre);
    assert.deepStrictEqual(await fotoCarga(cdOutro), antesOutro);

    await svc.associarCarga(tenant, op, com.CD_LOTE, { cdCarga: null });
    const limpo = await svc.listarLotes(tenant, { codigo: 'CDK-COM-CARGA' });
    assert.strictEqual(limpo[0].CD_CARGA, null);
    assert.deepStrictEqual(await fotoCarga(cdA), antesA);
    assert.deepStrictEqual(await fotoCarga(cdLivre), antesLivre);
  });

  await t.test('sequência só vale quando o lote pede; lote antigo continua livre', async () => {
    const legado = await pool.query(
      `INSERT INTO "WMS_CROSSDOCK_LOTE" ("TENANT_ID", "CODIGO", "FASE", "FG_EXIGIR_SEQUENCIA", "SG_USER")
       VALUES ($1, 'CDK-LEGADO', 'RECEBIMENTO', NULL, $2) RETURNING "CD_LOTE"`,
      [tenant, op]
    );
    const pulo = await svc.mudarFase(tenant, op, legado.rows[0].CD_LOTE, { fase: 'ENCERRADO' });
    assert.strictEqual(pulo.FASE, 'ENCERRADO');

    const rigor = await svc.criarLote(tenant, op, { codigo: 'CDK-SEQ', exigirSequencia: true });
    assert.strictEqual(String(rigor.FG_EXIGIR_SEQUENCIA).trim(), 'S');
    await rejeita(svc.mudarFase(tenant, op, rigor.CD_LOTE, { fase: 'EMBARCADO', exigirSequencia: true }), 409);
    const parado = await svc.listarLotes(tenant, { codigo: 'CDK-SEQ' });
    assert.strictEqual(parado[0].FASE, 'RECEBIMENTO');
    const passo = await svc.mudarFase(tenant, op, rigor.CD_LOTE, { fase: 'SEPARACAO', exigirSequencia: true });
    assert.strictEqual(passo.FASE, 'SEPARACAO');
    const igual = await svc.mudarFase(tenant, op, rigor.CD_LOTE, { fase: 'SEPARACAO', exigirSequencia: true });
    assert.strictEqual(igual.FASE, 'SEPARACAO');
    await rejeita(svc.mudarFase(tenant, op, rigor.CD_LOTE, { fase: 'RECEBIMENTO', exigirSequencia: true }), 409);
    const livre = await svc.mudarFase(tenant, op, rigor.CD_LOTE, { fase: 'ENCERRADO', exigirSequencia: false });
    assert.strictEqual(livre.FASE, 'ENCERRADO');
    assert.strictEqual(String(livre.FG_EXIGIR_SEQUENCIA).trim(), 'N');
  });

  await t.test('NF sem lote continua na fórmula e a expedição sem vínculo não muda', async () => {
    const dono = 8;
    const prod = 80;
    const solta = await novaNfe(tenant, dono, 9401, 'ENCERRADA', [{ cdProduto: prod, qtdConvertida: '4' }]);
    const noLote = await novaNfe(tenant, dono, 9402, 'ENCERRADA', [{ cdProduto: prod, qtdConvertida: '6' }]);
    const antesSolta = await fotoNfe(solta);
    assert.strictEqual(await saldo(tenant, dono, prod), 10);
    const lote = await svc.criarLote(tenant, op, { codigo: 'CDK-SALDO' });
    await svc.vincularNfes(tenant, op, lote.CD_LOTE, [noLote]);
    await svc.desvincularNfes(tenant, op, lote.CD_LOTE, [noLote]);
    assert.strictEqual(await saldo(tenant, dono, prod), 10);
    assert.deepStrictEqual(await fotoNfe(solta), antesSolta);
    const vinculosSolta = await pool.query(
      `SELECT COUNT(*)::int AS n FROM "WMS_CROSSDOCK_LOTE_NFE" WHERE "CD_NFE" = $1`,
      [solta]
    );
    assert.strictEqual(vinculosSolta.rows[0].n, 0);
    const mov = await pool.query(`SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ESTOQUE"`);
    assert.strictEqual(mov.rows[0].n, 0);

    const livre = await pool.query(
      `SELECT c."CD_CARGA" FROM "WMS_CARGA_PROGRAMADA" c
        WHERE c."TENANT_ID" = $1 AND c."NM_DESCRICAO" = 'Sem crossdock'`,
      [tenant]
    );
    const cdLivre = livre.rows[0].CD_CARGA;
    const antes = await fotoCarga(cdLivre);
    const apontada = await pool.query(
      `SELECT COUNT(*)::int AS n FROM "WMS_CROSSDOCK_LOTE" WHERE "CD_CARGA" = $1`,
      [cdLivre]
    );
    assert.strictEqual(apontada.rows[0].n, 0);
    assert.strictEqual(antes.expedicao.ST_EXPEDICAO, 'PRONTA_EXPEDICAO');
    assert.strictEqual(antes.carga.ST_CARGA, 'RASCUNHO');
    await svc.mudarFase(tenant, op, lote.CD_LOTE, { fase: 'PRE_EMBARQUE' });
    assert.deepStrictEqual(await fotoCarga(cdLivre), antes);
  });

  await t.test('cem lotes no mesmo dia seguem 0001 até 0100 sem repetir', async () => {
    const dia = svc.dataCodigoCrossdock(new Date());
    const prefixo = `CDK-${dia}-`;
    await pool.query(
      `INSERT INTO "WMS_CROSSDOCK_LOTE" ("TENANT_ID", "CODIGO", "FGACTIVE", "SG_USER") VALUES ($1, $2, 'S', $3)`,
      [tenant, prefixo + 'A', op]
    );
    const codigos = [];
    for (let i = 0; i < 100; i += 1) {
      const lote = await svc.criarLote(tenant, op, i === 0 ? { nome: 'Auto' } : {});
      codigos.push(lote.CODIGO);
      if (i === 0) assert.strictEqual(lote.NOME, 'Auto');
    }
    assert.strictEqual(codigos[0], prefixo + '0001');
    assert.strictEqual(codigos[99], prefixo + '0100');
    assert.strictEqual(new Set(codigos).size, 100);
    assert.deepStrictEqual(codigos.slice().sort(), codigos);
    const seguinte = await svc.criarLote(tenant, op, {});
    assert.strictEqual(seguinte.CODIGO, prefixo + '0101');
    await rejeita(svc.criarLote(tenant, op, { codigo: prefixo + '0001' }), 409);
    await pool.query(
      `INSERT INTO "WMS_CROSSDOCK_LOTE" ("TENANT_ID", "CODIGO", "FGACTIVE", "SG_USER") VALUES ($1, $2, 'N', $3)`,
      [tenant, prefixo + '0200', op]
    );
    const depoisInativo = await svc.criarLote(tenant, op, {});
    assert.strictEqual(depoisInativo.CODIGO, prefixo + '0201');
  });
});
