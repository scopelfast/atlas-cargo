'use strict';

/**
 * Pacote 1 — ocupação de endereço e conciliação.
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
const dbName = ('atlas_wms_fase5_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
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
let ocup;
let cob;
let posicao;
let ctrl;
let bancoCriado = false;
let seq = 300;
let seqChave = 5000;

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
    const quem = await ddl.query('SELECT current_database() AS d');
    if (String(quem.rows[0].d).toLowerCase() === BANCO_OPERACIONAL) {
      throw new Error('Recusa: current_database() = atlas_cargo_prd.');
    }
    await ddl.query(DDL);
    const endereco = fs.readFileSync(
      path.join(__dirname, '..', '..', 'scripts', 'adicionar_wms_endereco_informativo_postgres.sql'),
      'utf8'
    );
    const cena3d = fs.readFileSync(
      path.join(__dirname, '..', '..', 'scripts', 'adicionar_wms_endereco_cena3d_postgres.sql'),
      'utf8'
    );
    const ocupacao = fs.readFileSync(
      path.join(__dirname, '..', '..', 'scripts', 'adicionar_wms_ocupacao_endereco_postgres.sql'),
      'utf8'
    );
    await ddl.query(endereco);
    await ddl.query(cena3d);
    await ddl.query(ocupacao);
    await ddl.query(ocupacao);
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
  const quemPool = await pool.query('SELECT current_database() AS d');
  assert.notStrictEqual(String(quemPool.rows[0].d).toLowerCase(), BANCO_OPERACIONAL);
  assert.strictEqual(String(quemPool.rows[0].d), dbName);
  end = require('../../services/wms-endereco.service');
  ocup = require('../../services/wms-ocupacao-endereco.service');
  cob = require('../../services/wms-opl-cobertura-estoque.service');
  posicao = require('../../services/wms-relatorio-posicao-estoque.service');
  ctrl = require('../../controllers/wms-ocupacao-endereco.controller');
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

async function ledger(tenant, cdDono, cdProduto, qtd, tipo) {
  await pool.query(
    `INSERT INTO "WMS_MOVIMENTO_ESTOQUE" ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD", "TP_MOVIMENTO")
     VALUES ($1, $2, $3, $4, $5)`,
    [tenant, cdDono, cdProduto, qtd, tipo || 'AJUSTE']
  );
}

async function saldoOficial(tenant, cdDono, cdProduto) {
  const map = await cob.saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos(tenant, cdDono, pool);
  return Number(map.get(cdProduto) || 0);
}

async function qtdLedger(tenant) {
  const r = await pool.query(
    `SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ESTOQUE" WHERE "TENANT_ID" = $1`,
    [tenant]
  );
  return r.rows[0].n;
}

async function qtdHist(tenant, cdProduto) {
  const r = await pool.query(
    `SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ENDERECO"
      WHERE "TENANT_ID" = $1 AND "CD_PRODUTO" = $2::integer`,
    [tenant, cdProduto]
  );
  return r.rows[0].n;
}

async function lugar(tenant, codigo, extra) {
  const dep = await end.salvarDeposito(tenant, 'op', { CODIGO: 'CD-' + codigo, NOME: 'Galpão ' + codigo });
  assert.ok(dep.ok, dep.err);
  const saved = await end.salvarEndereco(tenant, 'op', Object.assign({
    CD_DEPOSITO: dep.ok.CD_DEPOSITO,
    CODIGO: codigo,
    TP_ENDERECO: 'ARMAZENAGEM',
    SITUACAO: 'LIVRE',
  }, extra || {}));
  assert.ok(saved.ok, saved.err);
  return saved.ok;
}

function corpoAloc(endId, cdDono, cdProduto, qtd, chave, extra) {
  return Object.assign({
    CD_ENDERECO: endId,
    CD_DONO: cdDono,
    CD_PRODUTO: cdProduto,
    QTD: qtd,
    IDEMPOTENCY_KEY: chave,
  }, extra || {});
}

test('ocupação distribui o saldo oficial sem alterá-lo', { concurrency: false }, async (t) => {
  await t.test('alocar não altera o saldo e a soma das ocupações fecha sem endereço', async () => {
    const tenant = 'f5-soma';
    const cdDono = seq++;
    const cdProduto = seq++;
    await dono(cdDono, tenant, 'Dono');
    await produto(cdProduto, tenant, cdDono, 'SKU-SOMA');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 10, 'L1')]);
    const a = await lugar(tenant, 'A1');
    const b = await lugar(tenant, 'B1');
    const antes = await saldoOficial(tenant, cdDono, cdProduto);
    const ledAntes = await qtdLedger(tenant);
    const r1 = await ocup.alocar(tenant, 'op', corpoAloc(a.CD_ENDERECO, cdDono, cdProduto, 3, 'k-soma-1'));
    const r2 = await ocup.alocar(tenant, 'op', corpoAloc(b.CD_ENDERECO, cdDono, cdProduto, 4, 'k-soma-2'));
    assert.strictEqual(r1.ok.QTD_ALOCADA, 3);
    assert.strictEqual(r2.ok.QTD_ALOCADA, 7);
    assert.strictEqual(r2.ok.QTD_SEM_ENDERECO, 3);
    assert.strictEqual(r2.ok.DIVERGENCIA_ENDERECAMENTO, 'N');
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), antes);
    assert.strictEqual(antes, 10);
    assert.strictEqual(await qtdLedger(tenant), ledAntes);
    const consulta = await ocup.consultarOcupacao(tenant, { cdDono, cdProduto });
    const soma = consulta.ok.linhas.reduce((s, l) => s + Number(l.QTD), 0);
    assert.strictEqual(soma, consulta.ok.QTD_ALOCADA);
    assert.strictEqual(consulta.ok.QTD_SEM_ENDERECO, 3);
    const pos = await posicao.listarPosicaoEstoque(tenant, cdDono);
    const linha = pos.linhas.find((l) => parseInt(l.CD_PRODUTO, 10) === cdProduto);
    assert.strictEqual(linha.QTD_SALDO_SKU, 10);
    assert.strictEqual(linha.QTD_ENDERECADA, 7);
    assert.strictEqual(linha.QTD_SEM_ENDERECO, 3);
    assert.strictEqual(linha.DIVERGENCIA_ENDERECAMENTO, 'N');
  });

  await t.test('alocação acima do saldo retorna 409 e não grava', async () => {
    const tenant = 'f5-teto';
    const cdDono = seq++;
    const cdProduto = seq++;
    await dono(cdDono, tenant, 'Dono');
    await produto(cdProduto, tenant, cdDono, 'SKU-TETO');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 10, 'L1')]);
    const a = await lugar(tenant, 'T1');
    const r = await ocup.alocar(tenant, 'op', corpoAloc(a.CD_ENDERECO, cdDono, cdProduto, 11, 'k-teto'));
    assert.strictEqual(r.status, 409);
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 10);
    assert.strictEqual(await qtdHist(tenant, cdProduto), 0);
    const linhas = await ocup.consultarOcupacao(tenant, { cdDono, cdProduto });
    assert.strictEqual(linhas.ok.linhas.length, 0);
    assert.strictEqual(linhas.ok.QTD_ALOCADA, 0);
  });

  await t.test('divergência negativa aparece na posição e bloqueia alocação nova', async () => {
    const tenant = 'f5-div';
    const cdDono = seq++;
    const cdProduto = seq++;
    await dono(cdDono, tenant, 'Dono');
    await produto(cdProduto, tenant, cdDono, 'SKU-DIV');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 10, 'L1')]);
    const a = await lugar(tenant, 'D1');
    const ok = await ocup.alocar(tenant, 'op', corpoAloc(a.CD_ENDERECO, cdDono, cdProduto, 10, 'k-div'));
    assert.ok(ok.ok);
    await ledger(tenant, cdDono, cdProduto, -4, 'BAIXA');
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 6);
    const pos = await posicao.listarPosicaoEstoque(tenant, cdDono);
    const linha = pos.linhas.find((l) => parseInt(l.CD_PRODUTO, 10) === cdProduto);
    assert.strictEqual(linha.QTD_SALDO_SKU, 6);
    assert.strictEqual(linha.QTD_ENDERECADA, 10);
    assert.strictEqual(linha.QTD_SEM_ENDERECO, -4);
    assert.strictEqual(linha.DIVERGENCIA_ENDERECAMENTO, 'S');
    const csv = posicao.linhasParaCsv([linha]);
    assert.ok(csv.split('\n')[0].endsWith('QTD_ENDERECADA;QTD_SEM_ENDERECO;DIVERGENCIA_ENDERECAMENTO'));
    assert.ok(csv.includes('10;-4;S'));
    const nova = await ocup.alocar(tenant, 'op', corpoAloc(a.CD_ENDERECO, cdDono, cdProduto, 1, 'k-div-2'));
    assert.strictEqual(nova.status, 409);
    assert.strictEqual(await qtdHist(tenant, cdProduto), 1);
    const ainda = await ocup.consultarOcupacao(tenant, { cdDono, cdProduto });
    assert.strictEqual(ainda.ok.QTD_ALOCADA, 10);
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 6);
  });

  await t.test('dois donos do mesmo tenant permanecem isolados', async () => {
    const tenant = 'f5-donos';
    const d1 = seq++;
    const d2 = seq++;
    const p1 = seq++;
    const p2 = seq++;
    await dono(d1, tenant, 'Um');
    await dono(d2, tenant, 'Dois');
    await produto(p1, tenant, d1, 'SKU');
    await produto(p2, tenant, d2, 'SKU');
    await nfe(tenant, d1, 'ENCERRADA', [item(p1, 10, 'L1')]);
    await nfe(tenant, d2, 'ENCERRADA', [item(p2, 6, 'L1')]);
    const a = await lugar(tenant, 'M1');
    const b = await lugar(tenant, 'M2');
    const r1 = await ocup.alocar(tenant, 'op', corpoAloc(a.CD_ENDERECO, d1, p1, 4, 'k-d1'));
    const r2 = await ocup.alocar(tenant, 'op', corpoAloc(b.CD_ENDERECO, d2, p2, 6, 'k-d2'));
    assert.strictEqual(r1.ok.QTD_SEM_ENDERECO, 6);
    assert.strictEqual(r2.ok.QTD_SEM_ENDERECO, 0);
    const so2 = await ocup.consultarOcupacao(tenant, { cdDono: d2, cdProduto: p2 });
    assert.strictEqual(so2.ok.linhas.length, 1);
    assert.strictEqual(so2.ok.linhas[0].CD_PRODUTO, p2);
    assert.strictEqual(so2.ok.QTD_ALOCADA, 6);
    assert.strictEqual(await saldoOficial(tenant, d1, p1), 10);
    assert.strictEqual(await saldoOficial(tenant, d2, p2), 6);
  });

  await t.test('dois tenants permanecem isolados e o corpo não escolhe o tenant', async () => {
    const t1 = 'f5-t1';
    const t2 = 'f5-t2';
    const d1 = seq++;
    const d2 = seq++;
    const p1 = seq++;
    const p2 = seq++;
    await dono(d1, t1, 'Um');
    await dono(d2, t2, 'Dois');
    await produto(p1, t1, d1, 'SKU');
    await produto(p2, t2, d2, 'SKU');
    await nfe(t1, d1, 'ENCERRADA', [item(p1, 8, 'L1')]);
    await nfe(t2, d2, 'ENCERRADA', [item(p2, 8, 'L1')]);
    const a = await lugar(t1, 'Z1');
    const res = mockRes();
    await ctrl.alocar({
      tenantId: t1,
      user: { login: 'op' },
      body: corpoAloc(a.CD_ENDERECO, d1, p1, 2, 'k-api', { TENANT_ID: t2, tenantId: t2 }),
    }, res);
    assert.strictEqual(res.statusCode, 200);
    const gravado = await pool.query(
      `SELECT "TENANT_ID", "QTD" FROM "WMS_OCUPACAO_ENDERECO" WHERE "CD_PRODUTO" = $1`,
      [p1]
    );
    assert.strictEqual(gravado.rows[0].TENANT_ID, t1);
    assert.strictEqual(Number(gravado.rows[0].QTD), 2);
    const outro = mockRes();
    await ctrl.porEndereco({ tenantId: t2, params: { id: String(a.CD_ENDERECO) }, query: {} }, outro);
    assert.strictEqual(outro.statusCode, 404);
    const alheio = await ocup.alocar(t2, 'op', corpoAloc(a.CD_ENDERECO, d2, p2, 1, 'k-t2'));
    assert.strictEqual(alheio.status, 404);
    const lista = await ocup.consultarOcupacao(t2, { cdDono: d2, cdProduto: p2 });
    assert.strictEqual(lista.ok.linhas.length, 0);
    assert.strictEqual(lista.ok.QTD_ALOCADA, 0);
  });

  await t.test('endereço inativo ou bloqueado não aceita alocação', async () => {
    const tenant = 'f5-bloq';
    const cdDono = seq++;
    const cdProduto = seq++;
    await dono(cdDono, tenant, 'Dono');
    await produto(cdProduto, tenant, cdDono, 'SKU-BL');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 9, 'L1')]);
    const inativo = await lugar(tenant, 'I1');
    await end.salvarEndereco(tenant, 'op', {
      CD_DEPOSITO: inativo.CD_DEPOSITO,
      CODIGO: 'I1',
      FGACTIVE: 'N',
    }, inativo.CD_ENDERECO);
    const rInat = await ocup.alocar(tenant, 'op', corpoAloc(inativo.CD_ENDERECO, cdDono, cdProduto, 1, 'k-inat'));
    assert.strictEqual(rInat.status, 409);
    const bloqueado = await lugar(tenant, 'BL1', { SITUACAO: 'BLOQUEADO' });
    const rBl = await ocup.alocar(tenant, 'op', corpoAloc(bloqueado.CD_ENDERECO, cdDono, cdProduto, 1, 'k-bl'));
    assert.strictEqual(rBl.status, 409);
    const inv = await lugar(tenant, 'INV1', { SITUACAO: 'INVENTARIO' });
    const rInv = await ocup.alocar(tenant, 'op', corpoAloc(inv.CD_ENDERECO, cdDono, cdProduto, 1, 'k-inv'));
    assert.strictEqual(rInv.status, 409);
    assert.strictEqual(await qtdHist(tenant, cdProduto), 0);
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 9);
  });

  await t.test('capacidade, monoproduto e monolote são respeitados', async () => {
    const tenant = 'f5-regra';
    const cdDono = seq++;
    const p1 = seq++;
    const p2 = seq++;
    await dono(cdDono, tenant, 'Dono');
    await produto(p1, tenant, cdDono, 'SKU-A');
    await produto(p2, tenant, cdDono, 'SKU-B');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(p1, 20, 'L1'), item(p2, 20, 'L1')]);
    const cap = await lugar(tenant, 'CAP', { QTD_CAPACIDADE: 10 });
    const ok = await ocup.alocar(tenant, 'op', corpoAloc(cap.CD_ENDERECO, cdDono, p1, 6, 'k-cap-1'));
    assert.ok(ok.ok);
    const estoura = await ocup.alocar(tenant, 'op', corpoAloc(cap.CD_ENDERECO, cdDono, p1, 5, 'k-cap-2'));
    assert.strictEqual(estoura.status, 409);
    assert.strictEqual((await ocup.consultarOcupacaoEndereco(tenant, cap.CD_ENDERECO)).ok.QTD_OCUPADA, 6);
    const mono = await lugar(tenant, 'MONO', { FG_MONOPRODUTO: 'S', FG_MONOLOTE: 'S' });
    const primeiro = await ocup.alocar(tenant, 'op', corpoAloc(mono.CD_ENDERECO, cdDono, p1, 2, 'k-mono-1', { LOTE: 'L1' }));
    assert.ok(primeiro.ok);
    const outroProd = await ocup.alocar(tenant, 'op', corpoAloc(mono.CD_ENDERECO, cdDono, p2, 1, 'k-mono-2', { LOTE: 'L1' }));
    assert.strictEqual(outroProd.status, 409);
    const outroLote = await ocup.alocar(tenant, 'op', corpoAloc(mono.CD_ENDERECO, cdDono, p1, 1, 'k-mono-3', { LOTE: 'L2' }));
    assert.strictEqual(outroLote.status, 409);
    const mesmo = await ocup.alocar(tenant, 'op', corpoAloc(mono.CD_ENDERECO, cdDono, p1, 1, 'k-mono-4', { LOTE: 'L1' }));
    assert.strictEqual(mesmo.ok.QTD_OCUPACAO, 3);
    const semMarca = await lugar(tenant, 'SEM', {});
    const base = await ocup.alocar(tenant, 'op', corpoAloc(semMarca.CD_ENDERECO, cdDono, p1, 1, 'k-sem-1'));
    assert.ok(base.ok);
    const mistura = await ocup.alocar(tenant, 'op', corpoAloc(semMarca.CD_ENDERECO, cdDono, p2, 1, 'k-sem-2'));
    assert.strictEqual(mistura.status, 409);
    assert.strictEqual(mistura.precisaAutorizacao, true);
    const lista = await end.listarEnderecos(tenant, { codigo: 'CAP' });
    const linha = lista.find((e) => e.CD_ENDERECO === cap.CD_ENDERECO);
    assert.strictEqual(linha.TP_ENDERECO, 'ARMAZENAGEM');
    assert.strictEqual(linha.QTD_CAPACIDADE, 10);
    assert.strictEqual(linha.QTD_OCUPADA, 6);
  });

  await t.test('a mesma chave não duplica e a retirada não mexe no saldo nem no histórico', async () => {
    const tenant = 'f5-idem';
    const cdDono = seq++;
    const cdProduto = seq++;
    await dono(cdDono, tenant, 'Dono');
    await produto(cdProduto, tenant, cdDono, 'SKU-ID');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 12, 'L1')]);
    await pool.query(
      `INSERT INTO "WMS_RESERVA_ESTOQUE_OPL" ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD_RESERVADA")
       VALUES ($1, $2, $3, 1)`,
      [tenant, cdDono, cdProduto]
    );
    const a = await lugar(tenant, 'ID1');
    const primeiro = await ocup.alocar(tenant, 'op', corpoAloc(a.CD_ENDERECO, cdDono, cdProduto, 4, 'k-idem'));
    const repetido = await ocup.alocar(tenant, 'op', corpoAloc(a.CD_ENDERECO, cdDono, cdProduto, 9, 'k-idem'));
    assert.strictEqual(repetido.ok.idempotente, true);
    assert.strictEqual(repetido.ok.CD_MOVIMENTO_ENDERECO, primeiro.ok.CD_MOVIMENTO_ENDERECO);
    assert.strictEqual(repetido.ok.QTD, 4);
    assert.strictEqual(await qtdHist(tenant, cdProduto), 1);
    const semMotivo = await ocup.retirar(tenant, 'op', corpoAloc(a.CD_ENDERECO, cdDono, cdProduto, 1, 'k-ret-sem'));
    assert.strictEqual(semMotivo.status, 400);
    const saldoAntes = await saldoOficial(tenant, cdDono, cdProduto);
    const ledAntes = await qtdLedger(tenant);
    const sai = await ocup.retirar(tenant, 'op', corpoAloc(a.CD_ENDERECO, cdDono, cdProduto, 2, 'k-ret', { MOTIVO: 'Ajuste conferido na doca' }));
    assert.strictEqual(sai.ok.QTD_OCUPACAO, 2);
    assert.strictEqual(sai.ok.TP_MOVIMENTO, 'RETIRADA');
    assert.strictEqual(sai.ok.MOTIVO, 'Ajuste conferido na doca');
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), saldoAntes);
    assert.strictEqual(saldoAntes, 12);
    assert.strictEqual(await qtdLedger(tenant), ledAntes);
    const acima = await ocup.retirar(tenant, 'op', corpoAloc(a.CD_ENDERECO, cdDono, cdProduto, 9, 'k-ret-acima', { MOTIVO: 'Tentativa' }));
    assert.strictEqual(acima.status, 409);
    const hist = await ocup.listarMovimentos(tenant, { cdProduto });
    assert.strictEqual(hist.length, 2);
    assert.strictEqual(hist[0].QTD, 4);
    assert.strictEqual(hist[0].TP_MOVIMENTO, 'ALOCACAO');
    assert.strictEqual(hist[1].QTD, 2);
    const pos = await posicao.listarPosicaoEstoque(tenant, cdDono);
    const linha = pos.linhas.find((l) => parseInt(l.CD_PRODUTO, 10) === cdProduto);
    assert.strictEqual(linha.QTD_SALDO_SKU, 12);
    assert.strictEqual(linha.QTD_RESERVA_SKU, 1);
    assert.strictEqual(linha.QTD_DISPONIVEL_SKU, 11);
    assert.strictEqual(linha.QTD_ENDERECADA, 2);
  });

  await t.test('entradas positiva, zero e negativa continuam na fórmula e o estoque antigo fica sem endereço', async () => {
    const tenant = 'f5-formula';
    const cdDono = seq++;
    const cdProduto = seq++;
    const antigo = seq++;
    await dono(cdDono, tenant, 'Dono');
    await produto(cdProduto, tenant, cdDono, 'SKU-F');
    await produto(antigo, tenant, cdDono, 'SKU-ANTIGO');
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 10, 'L1')]);
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, 0, 'L0')]);
    await nfe(tenant, cdDono, 'ENCERRADA', [item(cdProduto, -2, 'LN')]);
    await nfe(tenant, cdDono, 'ABERTA', [item(cdProduto, 40, 'LX')]);
    await nfe(tenant, cdDono, 'ENCERRADA', [item(antigo, 12, 'LA')]);
    await ledger(tenant, cdDono, cdProduto, -1, 'BAIXA');
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 7);
    const a = await lugar(tenant, 'F1');
    const ledAntes = await qtdLedger(tenant);
    const r = await ocup.alocar(tenant, 'op', corpoAloc(a.CD_ENDERECO, cdDono, cdProduto, 2, 'k-formula'));
    assert.strictEqual(r.ok.QTD_SALDO_OFICIAL, 7);
    assert.strictEqual(r.ok.QTD_SEM_ENDERECO, 5);
    assert.strictEqual(await saldoOficial(tenant, cdDono, cdProduto), 7);
    assert.strictEqual(await qtdLedger(tenant), ledAntes);
    const pos = await posicao.listarPosicaoEstoque(tenant, cdDono);
    const nova = pos.linhas.find((l) => parseInt(l.CD_PRODUTO, 10) === cdProduto);
    const velha = pos.linhas.find((l) => parseInt(l.CD_PRODUTO, 10) === antigo);
    assert.strictEqual(nova.QTD_SALDO_SKU, 7);
    assert.strictEqual(nova.QTD_ENDERECADA, 2);
    assert.strictEqual(nova.QTD_SEM_ENDERECO, 5);
    assert.strictEqual(velha.QTD_SALDO_SKU, 12);
    assert.strictEqual(velha.QTD_ENDERECADA, 0);
    assert.strictEqual(velha.QTD_SEM_ENDERECO, 12);
    assert.strictEqual(velha.DIVERGENCIA_ENDERECAMENTO, 'N');
    assert.strictEqual(await qtdHist(tenant, antigo), 0);
  });
});

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}
