'use strict';

/**
 * Fase 4 — endereço informativo.
 * Banco PostgreSQL temporário, criado e apagado por este arquivo.
 * Não usa atlas_cargo_prd. O script SQL roda só neste banco.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const { Client } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const BANCO_OPERACIONAL = 'atlas_cargo_prd';
const dbName = ('atlas_wms_fase4_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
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
  "CODIGO" VARCHAR(32),
  "NOME" VARCHAR(120),
  "MASCARA_CODIGO_PRODUTO" VARCHAR(40)
);
CREATE TABLE "WMS_PRODUTO_DONO" (
  "CD_PRODUTO" INTEGER PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CD_DONO" INTEGER NOT NULL,
  "CODIGO" VARCHAR(128) NOT NULL,
  "NOME" VARCHAR(200) NOT NULL,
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
`;

let pool;
let end;
let cob;
let posicao;
let bancoCriado = false;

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
    const script = fs.readFileSync(
      path.join(__dirname, '..', '..', 'scripts', 'adicionar_wms_endereco_informativo_postgres.sql'),
      'utf8'
    );
    await ddl.query(script);
    await ddl.query(script);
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
  end = require('../../services/wms-endereco.service');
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

async function dono(cd, tenant, nome) {
  await pool.query(
    `INSERT INTO "WMS_DONO_ESTOQUE" ("CD_DONO", "TENANT_ID", "CODIGO", "NOME") VALUES ($1, $2, $3, $4)`,
    [cd, tenant, 'D' + cd, nome]
  );
}

async function produto(cd, tenant, cdDono, codigo) {
  await pool.query(
    `INSERT INTO "WMS_PRODUTO_DONO" ("CD_PRODUTO", "TENANT_ID", "CD_DONO", "CODIGO", "NOME")
     VALUES ($1, $2, $3, $4, $5)`,
    [cd, tenant, cdDono, codigo, 'Produto ' + codigo]
  );
}

test('endereço informativo no banco descartável', { concurrency: false }, async (t) => {
  await t.test('cadastro, edição, inativação e código duplicado', async () => {
    const dep = await end.salvarDeposito('e4-a', 'op', { CODIGO: 'GALPAO', NOME: 'Galpão 1' });
    assert.strictEqual(dep.ok.CODIGO, 'GALPAO');
    const outro = await end.salvarDeposito('e4-a', 'op', { CODIGO: 'GALPAO-2', NOME: 'Galpão 2' });
    const dup = await end.salvarDeposito('e4-a', 'op', { CODIGO: 'galpao', NOME: 'Outro' });
    assert.strictEqual(dup.status, 409);
    const a1 = await end.salvarEndereco('e4-a', 'op', {
      CD_DEPOSITO: dep.ok.CD_DEPOSITO,
      CODIGO: 'A-01',
      SETOR: 'Seco',
      RUA: '1',
      MODULO: 'E2',
      NIVEL: '3',
      POSICAO: '04',
    });
    assert.strictEqual(a1.ok.ROTULO, 'GALPAO / A-01 (Seco / 1 / E2 / 3 / 04)');
    const mesmo = await end.salvarEndereco('e4-a', 'op', { CD_DEPOSITO: dep.ok.CD_DEPOSITO, CODIGO: 'a-01' });
    assert.strictEqual(mesmo.status, 409);
    const noutro = await end.salvarEndereco('e4-a', 'op', { CD_DEPOSITO: outro.ok.CD_DEPOSITO, CODIGO: 'A-01' });
    assert.ok(noutro.ok.CD_ENDERECO);
    const edit = await end.salvarEndereco('e4-a', 'op', {
      CD_DEPOSITO: dep.ok.CD_DEPOSITO,
      CODIGO: 'A-01',
      SETOR: 'Frio',
      FGACTIVE: 'N',
    }, a1.ok.CD_ENDERECO);
    assert.strictEqual(edit.ok.FGACTIVE, 'N');
    assert.strictEqual(edit.ok.SETOR, 'Frio');
    const qtd = await end.salvarEndereco('e4-a', 'op', { CD_DEPOSITO: dep.ok.CD_DEPOSITO, CODIGO: 'X', qtd: 4 });
    assert.strictEqual(qtd.status, 400);
  });

  await t.test('vários endereços por SKU, consulta dos dois lados e donos separados', async () => {
    await dono(1, 'e4-b', 'Dono 1');
    await dono(2, 'e4-b', 'Dono 2');
    await produto(11, 'e4-b', 1, 'SKU-IGUAL');
    await produto(22, 'e4-b', 2, 'SKU-IGUAL');
    const dep = await end.salvarDeposito('e4-b', 'op', { CODIGO: 'CD', NOME: 'Centro' });
    const a = await end.salvarEndereco('e4-b', 'op', { CD_DEPOSITO: dep.ok.CD_DEPOSITO, CODIGO: 'R1' });
    const b = await end.salvarEndereco('e4-b', 'op', { CD_DEPOSITO: dep.ok.CD_DEPOSITO, CODIGO: 'R2' });
    const v1 = await end.associarProduto('e4-b', 'op', a.ok.CD_ENDERECO, { CD_PRODUTO: 11, CD_DONO: 1 });
    const v2 = await end.associarProduto('e4-b', 'op', b.ok.CD_ENDERECO, { CODIGO: 'SKU-IGUAL', CD_DONO: 1 });
    assert.strictEqual(v1.ok.CD_PRODUTO, 11);
    assert.strictEqual(v2.ok.CD_PRODUTO, 11);
    const doSku = await end.listarEnderecosDoProduto('e4-b', 11);
    assert.strictEqual(doSku.ok.length, 2);
    const doEnd = await end.listarProdutosDoEndereco('e4-b', a.ok.CD_ENDERECO, 1);
    assert.strictEqual(doEnd.ok.length, 1);
    assert.strictEqual(doEnd.ok[0].CODIGO, 'SKU-IGUAL');
    const outroDono = await end.associarProduto('e4-b', 'op', a.ok.CD_ENDERECO, { CD_PRODUTO: 22 });
    assert.strictEqual(outroDono.ok.CD_DONO, 2);
    const soDono1 = await end.listarProdutosDoEndereco('e4-b', a.ok.CD_ENDERECO, 1);
    assert.strictEqual(soDono1.ok.length, 1);
    assert.strictEqual(soDono1.ok[0].CD_PRODUTO, 11);
    const filtro = await end.listarEnderecos('e4-b', { cdDono: 2 });
    assert.ok(filtro.some((e) => e.CD_ENDERECO === a.ok.CD_ENDERECO));
    assert.strictEqual(filtro.some((e) => e.CD_ENDERECO === b.ok.CD_ENDERECO), false);
    const errado = await end.associarProduto('e4-b', 'op', a.ok.CD_ENDERECO, { CD_PRODUTO: 11, CD_DONO: 2 });
    assert.strictEqual(errado.status, 400);
  });

  await t.test('endereço inativo continua visível e não aceita associação nova', async () => {
    await dono(3, 'e4-c', 'Dono');
    await produto(31, 'e4-c', 3, 'SKU-C');
    await produto(32, 'e4-c', 3, 'SKU-D');
    const dep = await end.salvarDeposito('e4-c', 'op', { CODIGO: 'CD', NOME: 'Centro' });
    const a = await end.salvarEndereco('e4-c', 'op', { CD_DEPOSITO: dep.ok.CD_DEPOSITO, CODIGO: 'P1' });
    await end.associarProduto('e4-c', 'op', a.ok.CD_ENDERECO, { CD_PRODUTO: 31 });
    await end.salvarEndereco('e4-c', 'op', { CD_DEPOSITO: dep.ok.CD_DEPOSITO, CODIGO: 'P1', FGACTIVE: 'N' }, a.ok.CD_ENDERECO);
    const lista = await end.listarEnderecosDoProduto('e4-c', 31);
    assert.strictEqual(lista.ok.length, 1);
    assert.ok(lista.ok[0].ROTULO.includes('(inativo)'));
    const nova = await end.associarProduto('e4-c', 'op', a.ok.CD_ENDERECO, { CD_PRODUTO: 32 });
    assert.strictEqual(nova.status, 409);
    const apaga = await end.excluirEndereco('e4-c', a.ok.CD_ENDERECO);
    assert.strictEqual(apaga.status, 409);
    await end.desassociarProduto('e4-c', a.ok.CD_ENDERECO, 31);
    const livre = await end.excluirEndereco('e4-c', a.ok.CD_ENDERECO);
    assert.strictEqual(livre.ok.excluido, true);
  });

  await t.test('outro tenant não vê nem associa', async () => {
    await dono(4, 'e4-d1', 'Um');
    await dono(5, 'e4-d2', 'Dois');
    await produto(41, 'e4-d1', 4, 'SKU');
    await produto(51, 'e4-d2', 5, 'SKU');
    const dep = await end.salvarDeposito('e4-d1', 'op', { CODIGO: 'CD', NOME: 'Centro' });
    const a = await end.salvarEndereco('e4-d1', 'op', { CD_DEPOSITO: dep.ok.CD_DEPOSITO, CODIGO: 'Z9' });
    await end.associarProduto('e4-d1', 'op', a.ok.CD_ENDERECO, { CD_PRODUTO: 41 });
    assert.strictEqual((await end.listarEnderecos('e4-d2', {})).length, 0);
    assert.strictEqual((await end.listarEnderecosDoProduto('e4-d2', 41)).status, 404);
    assert.strictEqual((await end.associarProduto('e4-d2', 'op', a.ok.CD_ENDERECO, { CD_PRODUTO: 51 })).status, 404);
    assert.strictEqual((await end.associarProduto('e4-d1', 'op', a.ok.CD_ENDERECO, { CD_PRODUTO: 51 })).status, 404);
    const mapa = await end.mapaEnderecos('e4-d1', 4);
    assert.strictEqual(mapa.length, 1);
    assert.ok(mapa[0].ENDERECOS.includes('Z9'));
    assert.strictEqual((await end.mapaEnderecos('e4-d2', 5)).length, 0);
  });

  await t.test('associar endereço não muda saldo físico nem disponível', async () => {
    await dono(6, 'e4-saldo', 'Dono');
    await produto(61, 'e4-saldo', 6, 'SKU-S');
    await pool.query(
      `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "ST_RECEBIMENTO", "CONFERENCIA_JSON")
       VALUES ('e4-saldo', 6, $1, 'ENCERRADA', $2::jsonb)`,
      [String(61).padStart(44, '0'), JSON.stringify([{ cdProduto: '61', qtdConvertida: '15', lote: 'L1' }])]
    );
    await pool.query(
      `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "ST_RECEBIMENTO", "CONFERENCIA_JSON")
       VALUES ('e4-saldo', 6, $1, 'ABERTA', $2::jsonb)`,
      [String(62).padStart(44, '0'), JSON.stringify([{ cdProduto: '61', qtdConvertida: '-3', lote: 'L2' }])]
    );
    await pool.query(
      `INSERT INTO "WMS_MOVIMENTO_ESTOQUE" ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD", "TP_MOVIMENTO")
       VALUES ('e4-saldo', 6, 61, -2, 'BAIXA')`
    );
    await pool.query(
      `INSERT INTO "WMS_RESERVA_ESTOQUE_OPL" ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD_RESERVADA")
       VALUES ('e4-saldo', 6, 61, 4)`
    );
    const antesMap = await cob.saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos('e4-saldo', 6, pool);
    const antes = await posicao.listarPosicaoEstoque('e4-saldo', 6);
    const linhaAntes = antes.linhas.find((l) => parseInt(l.CD_PRODUTO, 10) === 61);
    const dep = await end.salvarDeposito('e4-saldo', 'op', { CODIGO: 'CD', NOME: 'Centro' });
    const a = await end.salvarEndereco('e4-saldo', 'op', { CD_DEPOSITO: dep.ok.CD_DEPOSITO, CODIGO: 'P5' });
    await end.associarProduto('e4-saldo', 'op', a.ok.CD_ENDERECO, { CD_PRODUTO: 61, CD_DONO: 6 });
    const depoisMap = await cob.saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos('e4-saldo', 6, pool);
    const depois = await posicao.listarPosicaoEstoque('e4-saldo', 6);
    const linha = depois.linhas.find((l) => parseInt(l.CD_PRODUTO, 10) === 61);
    assert.strictEqual(Number(antesMap.get(61)), 13);
    assert.strictEqual(Number(depoisMap.get(61)), 13);
    assert.strictEqual(linhaAntes.QTD_SALDO_SKU, 13);
    assert.strictEqual(linha.QTD_SALDO_SKU, 13);
    assert.strictEqual(linha.QTD_RESERVA_SKU, 4);
    assert.strictEqual(linha.QTD_DISPONIVEL_SKU, 9);
    assert.ok(String(linha.ENDERECOS).includes('P5'));
    const movs = await pool.query(`SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ESTOQUE" WHERE "TENANT_ID" = 'e4-saldo'`);
    assert.strictEqual(movs.rows[0].n, 1);
  });
});
