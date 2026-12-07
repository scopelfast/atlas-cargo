'use strict';

/**
 * Fase 0 — banco PostgreSQL temporário, criado e apagado por este arquivo.
 * Não usa atlas_cargo_prd. Se não for possível criar o banco, o teste falha
 * sem escrever no banco operacional.
 */

const assert = require('assert');
const path = require('path');
const test = require('node:test');
const { Client } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const BANCO_OPERACIONAL = 'atlas_cargo_prd';
const dbName = ('atlas_wms_fase0_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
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
  "CD_DONO" SERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CODIGO" VARCHAR(32) NOT NULL,
  "NOME" VARCHAR(160) NOT NULL,
  "MASCARA_CODIGO_PRODUTO" VARCHAR(40),
  "FGACTIVE" CHAR(1) NOT NULL DEFAULT 'S'
);
CREATE TABLE "WMS_PRODUTO_DONO" (
  "CD_PRODUTO" SERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CD_DONO" INTEGER NOT NULL REFERENCES "WMS_DONO_ESTOQUE" ("CD_DONO"),
  "CODIGO" VARCHAR(128) NOT NULL,
  "NOME" VARCHAR(200) NOT NULL,
  "UNIDADE" VARCHAR(10),
  "CODIGO_BARRAS" VARCHAR(32),
  "NCM" VARCHAR(8),
  "PESO_KG" NUMERIC(12,3),
  "TIPO_ARMAZENAGEM" VARCHAR(20),
  "CD_CATEGORIA" INTEGER,
  "ORIGEM_CADASTRO" VARCHAR(24) NOT NULL DEFAULT 'MANUAL',
  "FG_FORNECEDOR_REF" CHAR(1) NOT NULL DEFAULT 'N',
  "FG_DESCARTAVEL" CHAR(1) NOT NULL DEFAULT 'N',
  "FG_CONTROLA_LOTE" CHAR(1) NOT NULL DEFAULT 'N',
  "FG_CONTROLA_VALIDADE" CHAR(1) NOT NULL DEFAULT 'N',
  "FGACTIVE" CHAR(1) NOT NULL DEFAULT 'S',
  "SG_USER" VARCHAR(64)
);
CREATE TABLE "WMS_NFE_ENTRADA" (
  "CD_NFE" SERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CD_DONO" INTEGER REFERENCES "WMS_DONO_ESTOQUE" ("CD_DONO"),
  "CHAVE_NFE" CHAR(44) NOT NULL,
  "CONFERENCIA_JSON" JSONB,
  "ST_RECEBIMENTO" VARCHAR(20) NOT NULL DEFAULT 'ABERTA',
  "DH_ENCERRAMENTO" TIMESTAMPTZ,
  "DH_REABERTURA" TIMESTAMPTZ,
  "SG_USER_REABERTURA" VARCHAR(64),
  "DS_MOTIVO_REABERTURA" VARCHAR(255)
);
CREATE TABLE "WMS_MOVIMENTO_ESTOQUE" (
  "CD_MOVIMENTO" BIGSERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CD_DONO" INTEGER NOT NULL REFERENCES "WMS_DONO_ESTOQUE" ("CD_DONO"),
  "CD_PRODUTO" INTEGER NOT NULL,
  "QTD" NUMERIC(18, 6) NOT NULL,
  "TP_MOVIMENTO" VARCHAR(32) NOT NULL,
  "REF_CD_CARGA" INTEGER,
  "REF_CD_OPL_ARQUIVO" INTEGER,
  "IDEMPOTENCY_KEY" VARCHAR(128) NOT NULL,
  "DH_REGISTRO" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "SG_USER" VARCHAR(64),
  CONSTRAINT uq_wms_movimento_est_tenant_idem UNIQUE ("TENANT_ID", "IDEMPOTENCY_KEY")
);
CREATE TABLE "WMS_TRANSFERENCIA_DONO" (
  "CD_TRANSFERENCIA" BIGSERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CD_DONO_ORIGEM" INTEGER NOT NULL REFERENCES "WMS_DONO_ESTOQUE" ("CD_DONO"),
  "CD_DONO_DESTINO" INTEGER NOT NULL REFERENCES "WMS_DONO_ESTOQUE" ("CD_DONO"),
  "CD_PRODUTO_ORIGEM" INTEGER NOT NULL,
  "CD_PRODUTO_DESTINO" INTEGER NOT NULL,
  "CODIGO_PRODUTO" VARCHAR(40) NOT NULL,
  "NM_PRODUTO_SNAPSHOT" VARCHAR(255),
  "LOTE" VARCHAR(60),
  "VALIDADE" DATE,
  "QTD" NUMERIC(18, 6) NOT NULL CHECK ("QTD" > 0),
  "MOTIVO" VARCHAR(255),
  "ST_TRANSFERENCIA" VARCHAR(16) NOT NULL DEFAULT 'EFETIVADA',
  "REF_CD_MOVIMENTO_SAIDA" BIGINT REFERENCES "WMS_MOVIMENTO_ESTOQUE" ("CD_MOVIMENTO"),
  "REF_CD_MOVIMENTO_ENTRADA" BIGINT REFERENCES "WMS_MOVIMENTO_ESTOQUE" ("CD_MOVIMENTO"),
  "DH_REGISTRO" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "DH_CANCELAMENTO" TIMESTAMPTZ,
  "SG_USER" VARCHAR(64),
  "SG_USER_CANCEL" VARCHAR(64),
  CONSTRAINT chk_transf_donos_diferentes CHECK ("CD_DONO_ORIGEM" <> "CD_DONO_DESTINO"),
  CONSTRAINT chk_transf_status CHECK ("ST_TRANSFERENCIA" IN ('EFETIVADA', 'CANCELADA'))
);
CREATE TABLE "WMS_INVENTARIO_SALDO_LOTE" (
  "CD_SALDO" SERIAL PRIMARY KEY,
  "TENANT_ID" VARCHAR(64) NOT NULL,
  "CD_DONO" INTEGER NOT NULL,
  "CD_PRODUTO" INTEGER NOT NULL,
  "LOTE" VARCHAR(60),
  "VALIDADE" DATE,
  "QTD" NUMERIC(18, 6) NOT NULL DEFAULT 0
);
`;

let pool;
let svc;
let cob;
let fx;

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
  } finally {
    await admin.end();
  }

  const ddl = new Client(cfg(dbName));
  await ddl.connect();
  try {
    if (ddl.database && String(ddl.database).toLowerCase() === BANCO_OPERACIONAL) {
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
  svc = require('../../services/wms-transferencia-dono.service');
  cob = require('../../services/wms-opl-cobertura-estoque.service');

  const dono = async (tenant, codigo, nome) => {
    const r = await pool.query(
      `INSERT INTO "WMS_DONO_ESTOQUE" ("TENANT_ID", "CODIGO", "NOME") VALUES ($1, $2, $3) RETURNING "CD_DONO"`,
      [tenant, codigo, nome]
    );
    return r.rows[0].CD_DONO;
  };
  const prod = async (tenant, cdDono, codigo) => {
    const r = await pool.query(
      `INSERT INTO "WMS_PRODUTO_DONO" ("TENANT_ID", "CD_DONO", "CODIGO", "NOME", "UNIDADE")
       VALUES ($1, $2, $3, $3, 'UN') RETURNING "CD_PRODUTO"`,
      [tenant, cdDono, codigo]
    );
    return r.rows[0].CD_PRODUTO;
  };

  const tenantA = 'fase0-a';
  const tenantB = 'fase0-b';
  const origem = await dono(tenantA, 'ORIG', 'Origem A');
  const destino = await dono(tenantA, 'DEST', 'Destino A');
  const outro = await dono(tenantB, 'OUTRO', 'Dono B');
  const formulaDono = await dono(tenantA, 'FORM', 'Formula');
  const cdProd = await prod(tenantA, origem, 'SKU1');
  const cdProdDest = await prod(tenantA, destino, 'SKU1');
  const cdProdB = await prod(tenantB, outro, 'SKU1');
  const cdFormula = await prod(tenantA, formulaDono, 'SKUF');

  const chave = (n) => String(n).padStart(44, '0');
  await pool.query(
    `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "ST_RECEBIMENTO", "CONFERENCIA_JSON")
     VALUES ($1, $2, $3, 'ABERTA', $4::jsonb)`,
    [tenantA, origem, chave(1), JSON.stringify([{ cdProduto: cdProd, qtdConvertida: '100' }])]
  );
  await pool.query(
    `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "ST_RECEBIMENTO", "CONFERENCIA_JSON", "DH_ENCERRAMENTO")
     VALUES ($1, $2, $3, 'ENCERRADA', $4::jsonb, CURRENT_TIMESTAMP)`,
    [tenantA, origem, chave(2), JSON.stringify([{ cdProduto: cdProd, qtdConvertida: '10' }])]
  );
  await pool.query(
    `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "ST_RECEBIMENTO", "CONFERENCIA_JSON")
     VALUES ($1, $2, $3, 'ENCERRADA', $4::jsonb)`,
    [tenantB, outro, chave(2), JSON.stringify([{ cdProduto: cdProdB, qtdConvertida: '99' }])]
  );
  await pool.query(
    `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "ST_RECEBIMENTO", "CONFERENCIA_JSON", "DH_ENCERRAMENTO")
     VALUES ($1, $2, $3, 'ENCERRADA', $4::jsonb, CURRENT_TIMESTAMP)`,
    [tenantA, formulaDono, chave(3), JSON.stringify([{ cdProduto: cdFormula, qtdConvertida: '6' }])]
  );
  const nfeReabrir = await pool.query(
    `INSERT INTO "WMS_NFE_ENTRADA" ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "ST_RECEBIMENTO", "CONFERENCIA_JSON", "DH_ENCERRAMENTO")
     VALUES ($1, $2, $3, 'ENCERRADA', $4::jsonb, CURRENT_TIMESTAMP) RETURNING "CD_NFE"`,
    [tenantA, formulaDono, chave(4), JSON.stringify([{ cdProduto: cdFormula, qtdConvertida: '4' }])]
  );

  fx = { tenantA, tenantB, origem, destino, outro, formulaDono, cdProd, cdProdDest, cdProdB, cdFormula, nfeReabrir: nfeReabrir.rows[0].CD_NFE };
});

test.after(async () => {
  if (pool) {
    try { await pool.end(); } catch (_) {}
  }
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

test('fórmula: NF aberta não entra, encerrada entra uma vez, outro tenant não entra', async () => {
  assert.strictEqual(await saldo(fx.tenantA, fx.origem, fx.cdProd), 10);
  assert.strictEqual(await saldo(fx.tenantB, fx.outro, fx.cdProdB), 99);
  assert.strictEqual(await saldo(fx.tenantA, fx.origem, fx.cdProdB), 0);
  assert.strictEqual(await saldo(fx.tenantA, fx.formulaDono, fx.cdFormula), 10);
});

test('fórmula: reabrir tira a quantidade da NF e movimento posterior continua na soma', async () => {
  await pool.query(
    `INSERT INTO "WMS_MOVIMENTO_ESTOQUE"
       ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD", "TP_MOVIMENTO", "IDEMPOTENCY_KEY")
     VALUES ($1, $2, $3, -1, 'EXPEDICAO_SAIDA', 'fase0-mov-formula')`,
    [fx.tenantA, fx.formulaDono, fx.cdFormula]
  );
  assert.strictEqual(await saldo(fx.tenantA, fx.formulaDono, fx.cdFormula), 9);
  await pool.query(
    `UPDATE "WMS_NFE_ENTRADA"
        SET "ST_RECEBIMENTO" = 'REABERTA',
            "DH_REABERTURA" = CURRENT_TIMESTAMP,
            "SG_USER_REABERTURA" = 'teste',
            "DS_MOTIVO_REABERTURA" = 'caracterizacao'
      WHERE "CD_NFE" = $1 AND "TENANT_ID" = $2`,
    [fx.nfeReabrir, fx.tenantA]
  );
  assert.strictEqual(await saldo(fx.tenantA, fx.formulaDono, fx.cdFormula), 5);
  const movs = await pool.query(
    `SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ESTOQUE" WHERE "IDEMPOTENCY_KEY" = 'fase0-mov-formula'`
  );
  assert.strictEqual(movs.rows[0].n, 1);
});

test('duas transferências concorrentes não consomem o mesmo saldo', async () => {
  const payload = (chave) => ({
    cdDonoOrigem: fx.origem,
    cdDonoDestino: fx.destino,
    codigoProduto: 'SKU1',
    qtd: 8,
    lote: 'L1',
    validade: '2027-01-01',
    motivo: 'concorrencia',
    idempotencyKey: chave,
  });
  const [a, b] = await Promise.all([
    svc.criarTransferencia(fx.tenantA, payload('conc-a'), 'operador'),
    svc.criarTransferencia(fx.tenantA, payload('conc-b'), 'operador'),
  ]);
  const oks = [a, b].filter((r) => r.ok);
  const erros = [a, b].filter((r) => r.err);
  assert.strictEqual(oks.length, 1, JSON.stringify([a, b]));
  assert.strictEqual(erros.length, 1);
  assert.strictEqual(erros[0].status, 409);
  const docs = await pool.query(
    `SELECT COUNT(*)::int AS n FROM "WMS_TRANSFERENCIA_DONO" WHERE "TENANT_ID" = $1 AND "MOTIVO" = 'concorrencia'`,
    [fx.tenantA]
  );
  assert.strictEqual(docs.rows[0].n, 1);
  assert.strictEqual(await saldo(fx.tenantA, fx.origem, fx.cdProd), 2);
  assert.strictEqual(await saldo(fx.tenantA, fx.destino, fx.cdProdDest), 8);
});

test('a mesma chave não grava a transferência duas vezes', async () => {
  const payload = {
    cdDonoOrigem: fx.origem,
    cdDonoDestino: fx.destino,
    codigoProduto: 'SKU1',
    qtd: 1,
    lote: 'L1',
    validade: '2027-01-01',
    motivo: 'idem',
    idempotencyKey: 'mesma-solicitacao',
  };
  const primeira = await svc.criarTransferencia(fx.tenantA, payload, 'operador');
  const segunda = await svc.criarTransferencia(fx.tenantA, payload, 'operador');
  assert.ok(primeira.ok, JSON.stringify(primeira));
  assert.ok(segunda.ok, JSON.stringify(segunda));
  assert.strictEqual(segunda.ok.repetida, true);
  assert.strictEqual(Number(segunda.ok.CD_TRANSFERENCIA), Number(primeira.ok.CD_TRANSFERENCIA));
  const docs = await pool.query(
    `SELECT COUNT(*)::int AS n FROM "WMS_TRANSFERENCIA_DONO" WHERE "TENANT_ID" = $1 AND "MOTIVO" = 'idem'`,
    [fx.tenantA]
  );
  assert.strictEqual(docs.rows[0].n, 1);
  assert.strictEqual(await saldo(fx.tenantA, fx.origem, fx.cdProd), 1);
});

test('cancelar gera o par inverso uma vez e a repetição não duplica', async () => {
  const criada = await svc.criarTransferencia(fx.tenantA, {
    cdDonoOrigem: fx.origem,
    cdDonoDestino: fx.destino,
    codigoProduto: 'SKU1',
    qtd: 1,
    lote: 'L1',
    validade: '2027-01-01',
    motivo: 'cancelar',
    idempotencyKey: 'doc-cancelar',
  }, 'operador');
  assert.ok(criada.ok, JSON.stringify(criada));
  const id = criada.ok.CD_TRANSFERENCIA;
  const cancel = await svc.cancelarTransferencia(fx.tenantA, id, 'operador', { motivoCancel: 'teste' });
  assert.ok(cancel.ok, JSON.stringify(cancel));
  assert.strictEqual(cancel.ok.ST_TRANSFERENCIA, 'CANCELADA');
  const deNovo = await svc.cancelarTransferencia(fx.tenantA, id, 'operador', { motivoCancel: 'teste' });
  assert.strictEqual(deNovo.status, 409);
  const tipos = await pool.query(
    `SELECT "TP_MOVIMENTO", COUNT(*)::int AS n
       FROM "WMS_MOVIMENTO_ESTOQUE"
      WHERE "TENANT_ID" = $1
        AND ("IDEMPOTENCY_KEY" LIKE $2 OR "IDEMPOTENCY_KEY" LIKE $3)
      GROUP BY "TP_MOVIMENTO"
      ORDER BY "TP_MOVIMENTO"`,
    [fx.tenantA, 'TRANSF|K|doc-cancelar|%', 'EST|TRANSF|' + id + '|%']
  );
  const porTipo = Object.fromEntries(tipos.rows.map((r) => [r.TP_MOVIMENTO, r.n]));
  assert.strictEqual(porTipo.TRANSFERENCIA_SAIDA, 1);
  assert.strictEqual(porTipo.TRANSFERENCIA_ENTRADA, 1);
  assert.strictEqual(porTipo.TRANSFERENCIA_ESTORNO_ENTRADA, 1);
  assert.strictEqual(porTipo.TRANSFERENCIA_ESTORNO_SAIDA, 1);
  assert.strictEqual(await saldo(fx.tenantA, fx.origem, fx.cdProd), 1);
  assert.strictEqual(await saldo(fx.tenantA, fx.destino, fx.cdProdDest), 9);
});

test('dono de outro tenant não é alcançado pela transferência', async () => {
  const cruzado = await svc.criarTransferencia(fx.tenantA, {
    cdDonoOrigem: fx.outro,
    cdDonoDestino: fx.destino,
    codigoProduto: 'SKU1',
    qtd: 1,
    lote: 'L1',
    validade: '2027-01-01',
    idempotencyKey: 'cruzado',
  }, 'operador');
  assert.strictEqual(cruzado.status, 400);
  const listaB = await svc.listarTransferencias(fx.tenantB, {});
  assert.ok(listaB.ok);
  assert.strictEqual(listaB.ok.itens.length, 0);
  const listaA = await svc.listarTransferencias(fx.tenantA, {});
  assert.ok(listaA.ok.itens.length > 0);
  assert.ok(listaA.ok.itens.every((row) => row.TENANT_ID === fx.tenantA));
});

let chaveSeq = 80;
function chaveNova() {
  chaveSeq += 1;
  return String(chaveSeq).padStart(44, '7');
}

/** Mesmo arredondamento de `saldoTravaSku` / posição de estoque. */
function arredondarSaldo(bruto) {
  const n = Number(bruto);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
}

async function novoPar(codigo) {
  const tenant = fx.tenantA;
  const origem = (await pool.query(
    `INSERT INTO "WMS_DONO_ESTOQUE" ("TENANT_ID", "CODIGO", "NOME") VALUES ($1, $2, $3) RETURNING "CD_DONO"`,
    [tenant, codigo + '-O', codigo + ' origem']
  )).rows[0].CD_DONO;
  const destino = (await pool.query(
    `INSERT INTO "WMS_DONO_ESTOQUE" ("TENANT_ID", "CODIGO", "NOME") VALUES ($1, $2, $3) RETURNING "CD_DONO"`,
    [tenant, codigo + '-D', codigo + ' destino']
  )).rows[0].CD_DONO;
  const insProd = async (cdDono) => (await pool.query(
    `INSERT INTO "WMS_PRODUTO_DONO" ("TENANT_ID", "CD_DONO", "CODIGO", "NOME", "UNIDADE")
     VALUES ($1, $2, $3, $3, 'UN') RETURNING "CD_PRODUTO"`,
    [tenant, cdDono, codigo]
  )).rows[0].CD_PRODUTO;
  return {
    tenant,
    origem,
    destino,
    cdOrig: await insProd(origem),
    cdDest: await insProd(destino),
    codigo,
  };
}

async function conferir(par, quantidades) {
  const linhas = quantidades.map((qtdConvertida) => ({ cdProduto: par.cdOrig, qtdConvertida }));
  await pool.query(
    `INSERT INTO "WMS_NFE_ENTRADA"
       ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "ST_RECEBIMENTO", "CONFERENCIA_JSON", "DH_ENCERRAMENTO")
     VALUES ($1, $2, $3, 'ENCERRADA', $4::jsonb, CURRENT_TIMESTAMP)`,
    [par.tenant, par.origem, chaveNova(), JSON.stringify(linhas)]
  );
}

function pedido(par, qtd, motivo, idempotencyKey) {
  return {
    cdDonoOrigem: par.origem,
    cdDonoDestino: par.destino,
    codigoProduto: par.codigo,
    qtd,
    lote: 'L1',
    validade: '2027-06-01',
    motivo,
    idempotencyKey,
  };
}

async function semGravacao(par, motivo) {
  const docs = await pool.query(
    `SELECT COUNT(*)::int AS n FROM "WMS_TRANSFERENCIA_DONO" WHERE "TENANT_ID" = $1 AND "MOTIVO" = $2`,
    [par.tenant, motivo]
  );
  const movs = await pool.query(
    `SELECT COUNT(*)::int AS n FROM "WMS_MOVIMENTO_ESTOQUE" WHERE "TENANT_ID" = $1 AND "CD_DONO" = $2 AND "CD_PRODUTO" = $3`,
    [par.tenant, par.origem, par.cdOrig]
  );
  assert.strictEqual(docs.rows[0].n, 0);
  assert.strictEqual(movs.rows[0].n, 0);
}

test('conferência com quantidade zero não aumenta o saldo e preview coincide com a gravação', async () => {
  assert.notStrictEqual(String(pool.options.database).toLowerCase(), BANCO_OPERACIONAL);
  const par = await novoPar('F0ZERO');
  await conferir(par, ['0', '0.000', '', '   ']);
  assert.strictEqual(await saldo(par.tenant, par.origem, par.cdOrig), 0);
  const prev = await svc.previewTransferencia(par.tenant, pedido(par, 1, 'qtd-zero', 'prev-zero'));
  assert.ok(prev.ok, JSON.stringify(prev));
  assert.strictEqual(prev.ok.saldoOrigem, 0);
  assert.strictEqual(prev.ok.saldoOk, false);
  const grav = await svc.criarTransferencia(par.tenant, pedido(par, 1, 'qtd-zero', 'grav-zero'), 'operador');
  assert.strictEqual(grav.status, 409);
  assert.strictEqual(grav.saldoOrigem, prev.ok.saldoOrigem);
  await semGravacao(par, 'qtd-zero');
});

test('conferência com quantidade negativa reduz o saldo oficial e não libera transferência', async () => {
  const par = await novoPar('F0NEG');
  await conferir(par, ['-4', '-1.2']);
  const bruto = await saldo(par.tenant, par.origem, par.cdOrig);
  assert.strictEqual(bruto, -5.2);
  const disponivel = arredondarSaldo(bruto);
  assert.strictEqual(disponivel, -5);
  const prev = await svc.previewTransferencia(par.tenant, pedido(par, 1, 'qtd-neg', 'prev-neg'));
  assert.ok(prev.ok, JSON.stringify(prev));
  assert.strictEqual(prev.ok.saldoOrigem, disponivel);
  assert.strictEqual(prev.ok.saldoOk, false);
  const grav = await svc.criarTransferencia(par.tenant, pedido(par, 1, 'qtd-neg', 'grav-neg'), 'operador');
  assert.strictEqual(grav.status, 409);
  assert.strictEqual(grav.saldoOrigem, prev.ok.saldoOrigem);
  await semGravacao(par, 'qtd-neg');
});

test('conferência com quantidade positiva: preview e gravação usam o saldo arredondado', async () => {
  const par = await novoPar('F0POS');
  await conferir(par, ['6', '2.4']);
  const bruto = await saldo(par.tenant, par.origem, par.cdOrig);
  assert.strictEqual(bruto, 8.4);
  const disponivel = arredondarSaldo(bruto);
  assert.strictEqual(disponivel, 8);
  const prev = await svc.previewTransferencia(par.tenant, pedido(par, 8, 'qtd-pos', 'prev-pos'));
  assert.ok(prev.ok, JSON.stringify(prev));
  assert.strictEqual(prev.ok.saldoOrigem, disponivel);
  assert.strictEqual(prev.ok.saldoOk, true);
  const grav = await svc.criarTransferencia(par.tenant, pedido(par, 8, 'qtd-pos', 'grav-pos'), 'operador');
  assert.ok(grav.ok, JSON.stringify(grav));
  assert.strictEqual(grav.status, 201);
  assert.strictEqual(grav.ok.saldoOrigemAntes, prev.ok.saldoOrigem);
  assert.strictEqual(await saldo(par.tenant, par.origem, par.cdOrig), 0.4);
  const depois = await svc.previewTransferencia(par.tenant, pedido(par, 1, 'qtd-pos-2', 'prev-pos-2'));
  assert.strictEqual(depois.ok.saldoOrigem, arredondarSaldo(0.4));
  assert.strictEqual(depois.ok.saldoOk, false);
});

test('linhas positivas, zero e negativas: preview e gravação batem com a soma oficial', async () => {
  const par = await novoPar('F0MIX');
  await conferir(par, ['10', '0', '-3', '', null]);
  const bruto = await saldo(par.tenant, par.origem, par.cdOrig);
  assert.strictEqual(bruto, 7);
  const prev = await svc.previewTransferencia(par.tenant, pedido(par, 7, 'qtd-mix', 'prev-mix'));
  assert.ok(prev.ok, JSON.stringify(prev));
  assert.strictEqual(prev.ok.saldoOrigem, arredondarSaldo(bruto));
  assert.strictEqual(prev.ok.saldoOk, true);
  const acima = await svc.criarTransferencia(par.tenant, pedido(par, 8, 'qtd-mix-acima', 'mix-acima'), 'operador');
  assert.strictEqual(acima.status, 409);
  assert.strictEqual(acima.saldoOrigem, prev.ok.saldoOrigem);
  await semGravacao(par, 'qtd-mix-acima');
  const grav = await svc.criarTransferencia(par.tenant, pedido(par, 7, 'qtd-mix', 'grav-mix'), 'operador');
  assert.ok(grav.ok, JSON.stringify(grav));
  assert.strictEqual(grav.ok.saldoOrigemAntes, prev.ok.saldoOrigem);
  assert.strictEqual(await saldo(par.tenant, par.origem, par.cdOrig), 0);
  const depois = await svc.previewTransferencia(par.tenant, pedido(par, 1, 'qtd-mix-2', 'prev-mix-2'));
  assert.strictEqual(depois.ok.saldoOrigem, 0);
  assert.strictEqual(depois.ok.saldoOk, false);
});

test('quantidade negativa não é descartada no arredondamento: preview não fica acima da gravação', async () => {
  const par = await novoPar('F0DEC');
  await conferir(par, ['10.6', '-0.2']);
  const bruto = await saldo(par.tenant, par.origem, par.cdOrig);
  assert.strictEqual(bruto, 10.4);
  const disponivel = arredondarSaldo(bruto);
  assert.strictEqual(disponivel, 10);
  const prevCheio = await svc.previewTransferencia(par.tenant, pedido(par, 10.4, 'qtd-dec-acima', 'prev-dec-acima'));
  assert.strictEqual(prevCheio.ok.saldoOrigem, disponivel);
  assert.strictEqual(prevCheio.ok.saldoOk, false);
  const acima = await svc.criarTransferencia(par.tenant, pedido(par, 10.4, 'qtd-dec-acima', 'grav-dec-acima'), 'operador');
  assert.strictEqual(acima.status, 409);
  assert.strictEqual(acima.saldoOrigem, prevCheio.ok.saldoOrigem);
  await semGravacao(par, 'qtd-dec-acima');
  const prev = await svc.previewTransferencia(par.tenant, pedido(par, 10, 'qtd-dec', 'prev-dec'));
  assert.strictEqual(prev.ok.saldoOk, true);
  const grav = await svc.criarTransferencia(par.tenant, pedido(par, 10, 'qtd-dec', 'grav-dec'), 'operador');
  assert.ok(grav.ok, JSON.stringify(grav));
  assert.strictEqual(grav.ok.saldoOrigemAntes, prev.ok.saldoOrigem);
  assert.strictEqual(grav.ok.saldoOrigemAntes, disponivel);
});

test('transferência superior ao saldo disponível é recusada na pré-validação e na gravação', async () => {
  const par = await novoPar('F0ACIMA');
  await conferir(par, ['4']);
  const prev = await svc.previewTransferencia(par.tenant, pedido(par, 5, 'qtd-acima', 'prev-acima'));
  assert.ok(prev.ok, JSON.stringify(prev));
  assert.strictEqual(prev.ok.saldoOrigem, 4);
  assert.strictEqual(prev.ok.saldoOk, false);
  const grav = await svc.criarTransferencia(par.tenant, pedido(par, 5, 'qtd-acima', 'grav-acima'), 'operador');
  assert.strictEqual(grav.status, 409);
  assert.strictEqual(grav.saldoOrigem, 4);
  await semGravacao(par, 'qtd-acima');
  assert.strictEqual(await saldo(par.tenant, par.origem, par.cdOrig), 4);
});
