'use strict';

/**
 * Posição de estoque comparada à fórmula oficial.
 * Banco PostgreSQL temporário, criado e apagado por este arquivo.
 * Não usa atlas_cargo_prd.
 */

const assert = require('assert');
const path = require('path');
const test = require('node:test');
const { Client } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const BANCO_OPERACIONAL = 'atlas_cargo_prd';
const dbName = ('atlas_wms_posicao_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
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
CREATE TABLE "WMS_CROSSDOCK_LOTE" (
  "CD_LOTE" SERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CODIGO" VARCHAR(40) NOT NULL
);
CREATE TABLE "WMS_CROSSDOCK_LOTE_NFE" (
  "CD_LOTE" INTEGER NOT NULL,
  "CD_NFE" INTEGER NOT NULL,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "DH_DESVINCULO" TIMESTAMPTZ,
  PRIMARY KEY ("CD_LOTE", "CD_NFE")
);
`;

let pool;
let cob;
let posicao;
let bancoCriado = false;
let seq = 1;
let seqChave = 2000;

function chave44() {
  seqChave += 1;
  return String(seqChave).padStart(44, '0');
}

function arredondado(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.round(v);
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

async function base(tenant, nome, codigo) {
  const cdDono = seq++;
  const cdProduto = seq++;
  await pool.query(
    `INSERT INTO "WMS_DONO_ESTOQUE" ("CD_DONO", "TENANT_ID", "NOME") VALUES ($1, $2, $3)`,
    [cdDono, tenant, nome]
  );
  await pool.query(
    `INSERT INTO "WMS_PRODUTO_DONO" ("CD_PRODUTO", "TENANT_ID", "CD_DONO", "CODIGO", "NOME")
     VALUES ($1, $2, $3, $4, $5)`,
    [cdProduto, tenant, cdDono, codigo, 'Produto ' + codigo]
  );
  return { cdDono, cdProduto };
}

async function nfe(tenant, cdDono, st, linhas) {
  await pool.query(
    `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "ST_RECEBIMENTO", "CONFERENCIA_JSON")
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [tenant, cdDono, chave44(), st, JSON.stringify(linhas)]
  );
}

function item(cdProduto, qtd, lote) {
  return { cdProduto: String(cdProduto), qtdConvertida: String(qtd), lote: lote || '', validade: '' };
}

async function mov(tenant, cdDono, cdProduto, qtd, tipo) {
  await pool.query(
    `INSERT INTO "WMS_MOVIMENTO_ESTOQUE" ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD", "TP_MOVIMENTO")
     VALUES ($1, $2, $3, $4, $5)`,
    [tenant, cdDono, cdProduto, qtd, tipo]
  );
}

async function oficial(tenant, cdDono, cdProduto) {
  const map = await cob.saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos(tenant, cdDono, pool);
  if (!map.has(Number(cdProduto))) return 0;
  return Number(map.get(Number(cdProduto)));
}

async function linhasDe(tenant, cdDono) {
  const { linhas } = await posicao.listarPosicaoEstoque(tenant, cdDono);
  return linhas;
}

function saldoPosicao(linhas, cdProduto) {
  const hits = (linhas || []).filter((r) => parseInt(r.CD_PRODUTO, 10) === cdProduto);
  if (!hits.length) return 0;
  const saldo = hits[0].QTD_SALDO_SKU;
  for (const h of hits) assert.strictEqual(h.QTD_SALDO_SKU, saldo);
  return saldo;
}

async function confere(tenant, cdDono, cdProduto) {
  const bruto = await oficial(tenant, cdDono, cdProduto);
  const linhas = await linhasDe(tenant, cdDono);
  const saldo = saldoPosicao(linhas, cdProduto);
  assert.strictEqual(saldo, arredondado(bruto));
  return { bruto, saldo, linhas };
}

test('posição e fórmula oficial', { concurrency: false }, async (t) => {
  await t.test('quantidade positiva', async () => {
    const tenant = 'pos-mais';
    const { cdDono, cdProduto } = await base(tenant, 'Dono', 'SKU-MAIS');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 12, 'L1')]);
    const r = await confere(tenant, cdDono, cdProduto);
    assert.strictEqual(r.bruto, 12);
    assert.strictEqual(r.saldo, 12);
  });

  await t.test('quantidade zero', async () => {
    const tenant = 'pos-zero';
    const { cdDono, cdProduto } = await base(tenant, 'Dono', 'SKU-ZERO');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 0, 'L0')]);
    const r = await confere(tenant, cdDono, cdProduto);
    assert.strictEqual(r.bruto, 0);
    assert.strictEqual(r.saldo, 0);
    assert.ok(r.linhas.some((l) => parseInt(l.CD_PRODUTO, 10) === cdProduto));
  });

  await t.test('quantidade negativa', async () => {
    const tenant = 'pos-neg';
    const { cdDono, cdProduto } = await base(tenant, 'Dono', 'SKU-NEG');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, -4, 'L1')]);
    const r = await confere(tenant, cdDono, cdProduto);
    assert.strictEqual(r.bruto, -4);
    assert.strictEqual(r.saldo, -4);
  });

  await t.test('positivas e negativas na mesma conferência', async () => {
    const tenant = 'pos-misto';
    const { cdDono, cdProduto } = await base(tenant, 'Dono', 'SKU-MISTO');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 10, 'A'), item(cdProduto, -3, 'B')]);
    const r = await confere(tenant, cdDono, cdProduto);
    assert.strictEqual(r.bruto, 7);
    assert.strictEqual(r.saldo, 7);
  });

  await t.test('movimentos de entrada e saída no ledger', async () => {
    const tenant = 'pos-mov';
    const { cdDono, cdProduto } = await base(tenant, 'Dono', 'SKU-MOV');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 10, 'L1')]);
    await mov(tenant, cdDono, cdProduto, 4, 'AJUSTE_ENTRADA');
    await mov(tenant, cdDono, cdProduto, -1, 'BAIXA');
    const r = await confere(tenant, cdDono, cdProduto);
    assert.strictEqual(r.bruto, 13);
    assert.strictEqual(r.saldo, 13);
  });

  await t.test('arredondamento já usado pelo sistema', async () => {
    const tenant = 'pos-round';
    const { cdDono, cdProduto } = await base(tenant, 'Dono', 'SKU-RND');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 10.6, 'L1')]);
    const r = await confere(tenant, cdDono, cdProduto);
    assert.ok(Math.abs(r.bruto - 10.6) < 1e-6);
    assert.strictEqual(r.saldo, 11);
  });

  await t.test('dois donos com o mesmo SKU', async () => {
    const tenant = 'pos-donos';
    const a = await base(tenant, 'Dono A', 'SKU-IGUAL');
    const b = await base(tenant, 'Dono B', 'SKU-IGUAL');
    await nfe(tenant, a.cdDono, 'ENCERRADA', [item(a.cdProduto, 5, 'L1')]);
    await nfe(tenant, b.cdDono, 'ENCERRADA', [item(b.cdProduto, -2, 'L1')]);
    const tudo = await posicao.listarPosicaoEstoque(tenant, null);
    assert.strictEqual(saldoPosicao(tudo.linhas, a.cdProduto), arredondado(await oficial(tenant, a.cdDono, a.cdProduto)));
    assert.strictEqual(saldoPosicao(tudo.linhas, b.cdProduto), arredondado(await oficial(tenant, b.cdDono, b.cdProduto)));
    const soA = await linhasDe(tenant, a.cdDono);
    assert.strictEqual(soA.some((l) => parseInt(l.CD_PRODUTO, 10) === b.cdProduto), false);
    assert.strictEqual(saldoPosicao(soA, a.cdProduto), 5);
    assert.strictEqual(saldoPosicao(await linhasDe(tenant, b.cdDono), b.cdProduto), -2);
  });

  await t.test('dois tenants', async () => {
    const a = await base('pos-ta', 'A', 'SKU-T');
    const b = await base('pos-tb', 'B', 'SKU-T');
    await nfe('pos-ta', a.cdDono, 'ENCERRADA', [item(a.cdProduto, 8, 'L1')]);
    await nfe('pos-tb', b.cdDono, 'ENCERRADA', [item(b.cdProduto, 30, 'L1')]);
    const la = await confere('pos-ta', a.cdDono, a.cdProduto);
    const lb = await confere('pos-tb', b.cdDono, b.cdProduto);
    assert.strictEqual(la.saldo, 8);
    assert.strictEqual(lb.saldo, 30);
    assert.strictEqual(la.linhas.some((l) => parseInt(l.CD_DONO, 10) === b.cdDono), false);
  });

  await t.test('NF aberta não entra e NF encerrada entra', async () => {
    const tenant = 'pos-nf';
    const { cdDono, cdProduto } = await base(tenant, 'Dono', 'SKU-NF');
    await nfe(tenant, cdDono, 'ABERTA', [item(cdProduto, 100, 'A')]);
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 6, 'B')]);
    const r = await confere(tenant, cdDono, cdProduto);
    assert.strictEqual(r.bruto, 6);
    assert.strictEqual(r.saldo, 6);
    assert.strictEqual(r.linhas.filter((l) => parseInt(l.CD_PRODUTO, 10) === cdProduto).length, 1);
  });

  await t.test('reserva OPL não muda o saldo físico', async () => {
    const tenant = 'pos-res';
    const { cdDono, cdProduto } = await base(tenant, 'Dono', 'SKU-RES');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 20, 'L1')]);
    await pool.query(
      `INSERT INTO "WMS_RESERVA_ESTOQUE_OPL" ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD_RESERVADA")
       VALUES ($1, $2, $3, 5)`,
      [tenant, cdDono, cdProduto]
    );
    const r = await confere(tenant, cdDono, cdProduto);
    const linha = r.linhas.find((l) => parseInt(l.CD_PRODUTO, 10) === cdProduto);
    assert.strictEqual(r.bruto, 20);
    assert.strictEqual(linha.QTD_SALDO_SKU, 20);
    assert.strictEqual(linha.QTD_RESERVA_SKU, 5);
    assert.strictEqual(linha.QTD_DISPONIVEL_SKU, 15);
  });

  await t.test('classificação de cross-dock permanece e o saldo físico segue a fórmula', async () => {
    const tenant = 'pos-cdk';
    const { cdDono, cdProduto } = await base(tenant, 'Dono', 'SKU-CDK');
    const ins = await pool.query(
      `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "ST_RECEBIMENTO", "CONFERENCIA_JSON")
       VALUES ($1, $2, $3, 'ENCERRADA', $4::jsonb) RETURNING "CD_NFE"`,
      [tenant, cdDono, chave44(), JSON.stringify([item(cdProduto, 9, 'L1')])]
    );
    const lote = await pool.query(
      `INSERT INTO "WMS_CROSSDOCK_LOTE" ("TENANT_ID", "CODIGO") VALUES ($1, 'CDK-1') RETURNING "CD_LOTE"`,
      [tenant]
    );
    await pool.query(
      `INSERT INTO "WMS_CROSSDOCK_LOTE_NFE" ("CD_LOTE", "CD_NFE", "TENANT_ID") VALUES ($1, $2, $3)`,
      [lote.rows[0].CD_LOTE, ins.rows[0].CD_NFE, tenant]
    );
    const r = await confere(tenant, cdDono, cdProduto);
    const linha = r.linhas.find((l) => parseInt(l.CD_PRODUTO, 10) === cdProduto);
    assert.strictEqual(r.saldo, 9);
    assert.strictEqual(linha.QTD_CROSSDOCK, 9);
    assert.ok(String(linha.CROSSDOCK_LOTES).includes('CDK-1'));
    const csv = posicao.linhasParaCsv([linha]);
    const cab = csv.split('\n')[0].split(';');
    assert.strictEqual(cab[cab.length - 1], 'DIVERGENCIA_ENDERECAMENTO');
    assert.strictEqual(cab[cab.length - 2], 'QTD_SEM_ENDERECO');
    assert.strictEqual(cab[cab.length - 3], 'QTD_ENDERECADA');
    assert.strictEqual(cab[cab.length - 4], 'ENDERECOS');
    assert.strictEqual(cab.indexOf('QTD_SALDO_SKU') < cab.indexOf('QTD_CROSSDOCK'), true);
    assert.strictEqual(cab.indexOf('QTD_CROSSDOCK') < cab.indexOf('ENDERECOS'), true);
  });
});
