'use strict';

/**
 * O emitente do XML vira embarcador num banco descartável.
 * Não escreve em atlas_cargo_prd.
 */

const assert = require('assert');
const path = require('path');
const test = require('node:test');
const { Client } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const { parseNfeXml } = require('../../services/wms-nfe-xml-parse.service');

const BANCO_OPERACIONAL = 'atlas_cargo_prd';
const dbName = ('atlas_wms_emb_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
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

const CHAVE = '35260699999999000199550010000000011000000015';
const XML = `<?xml version="1.0"?>
<nfeProc><NFe><infNFe Id="NFe${CHAVE}">
<ide><nNF>1</nNF><serie>1</serie><finNFe>1</finNFe></ide>
<emit><CNPJ>99999999000199</CNPJ><xNome>Embarcador 01</xNome><xFant>Emb 01</xFant>
<enderEmit><xLgr>Rua Teste</xLgr><nro>123</nro><xBairro>Bairro Teste</xBairro><xMun>Cidade Teste</xMun><UF>PR</UF><CEP>80000000</CEP><fone>4100000000</fone></enderEmit>
</emit>
<dest><CNPJ>88888888000188</CNPJ><xNome>Destinatário 01</xNome></dest>
<det nItem="1"><prod><cProd>SKU001</cProd><xProd>Produto Teste 001</xProd><qCom>1</qCom></prod></det>
</infNFe></NFe></nfeProc>`;

test('o XML traz nome, documento e endereço do emitente', () => {
  assert.strictEqual(CHAVE.length, 44);
  const parsed = parseNfeXml(XML);
  assert.ok(parsed.ok, parsed.err);
  assert.strictEqual(parsed.ok.cnpj_emitente, '99999999000199');
  assert.strictEqual(parsed.ok.xnome_emit, 'Embarcador 01');
  assert.strictEqual(parsed.ok.xlgr_emit, 'Rua Teste');
  assert.strictEqual(parsed.ok.nro_emit, '123');
  assert.strictEqual(parsed.ok.xbairro_emit, 'Bairro Teste');
  assert.strictEqual(parsed.ok.fone_emit, '4100000000');
});

const DDL = `
CREATE TABLE "CADASTROGERAL" (
  "CDCADASTRO" numeric(15,0) PRIMARY KEY,
  "CGCCPF" varchar(14) NOT NULL,
  "RZSOCIAL" varchar(60) NOT NULL,
  "NMFANTASIA" varchar(30),
  "FGFISICAJURIDICA" char(1),
  "CEP" numeric(10,0),
  "ENDERECO" varchar(100),
  "NRENDERECO" int,
  "COMPLEND" varchar(60),
  "BAIRRO" varchar(30),
  "NRCELULAR" varchar(20) NOT NULL,
  "FGACTIVE" char(1) DEFAULT 'A',
  "FGTIPOCADASTRO" char(1),
  "FGEMBARCADOR" char(1) DEFAULT 'N',
  "FGRASTREADO" char(1) NOT NULL DEFAULT 'N',
  "DHMAINTENANCE" timestamp,
  "SGUSER" varchar(50),
  "SERVERORIG" varchar(50),
  "TENANT_ID" varchar(64) NOT NULL,
  UNIQUE ("TENANT_ID", "CGCCPF")
);
CREATE TABLE "WMS_CROSSDOCK_LOTE" (
  "CD_LOTE" integer PRIMARY KEY,
  "TENANT_ID" varchar(64) NOT NULL,
  "CD_EMBARCADOR" numeric(15,0),
  "DH_MAINTENANCE" timestamp,
  "FGACTIVE" char(1) NOT NULL DEFAULT 'S'
);
`;

let svc;
let pool;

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
  throw new Error('Não foi possível abrir um banco administrativo. ' + erros.join(' | '));
}

test('importar o emitente cria o embarcador e preenche a carreta vazia', async (t) => {
  recusarOperacional(dbName);
  const admin = await conectarAdmin();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const prep = new Client(cfg(dbName));
  await prep.connect();
  await prep.query(DDL);
  await prep.query(
    `INSERT INTO "CADASTROGERAL"
       ("CDCADASTRO", "CGCCPF", "RZSOCIAL", "NRCELULAR", "FGACTIVE", "FGEMBARCADOR", "FGRASTREADO", "TENANT_ID")
     VALUES (4, '77777777000177', 'Cliente 01', '0', 'A', 'N', 'N', 'tenant-teste')`
  );
  await prep.query(
    `INSERT INTO "WMS_CROSSDOCK_LOTE" ("CD_LOTE", "TENANT_ID") VALUES (10, 'tenant-teste'), (11, 'tenant-teste')`
  );
  await prep.query(
    `UPDATE "WMS_CROSSDOCK_LOTE" SET "CD_EMBARCADOR" = 4 WHERE "CD_LOTE" = 11`
  );
  await prep.end();

  process.env.DB_DATABASE = dbName;
  const dbPath = require.resolve('../../config/db');
  delete require.cache[dbPath];
  delete require.cache[require.resolve('../../services/wms-embarcador-xml.service')];
  svc = require('../../services/wms-embarcador-xml.service');
  pool = require('../../config/db').pool;
  const atual = await pool.query('SELECT current_database() AS d');
  recusarOperacional(atual.rows[0].d);

  t.after(async () => {
    try { await pool.end(); } catch (_) {}
    const drop = await conectarAdmin();
    await drop.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await drop.end();
  });

  assert.strictEqual(svc.documentoFiscal('99999999000199'), '99999999000199');
  assert.strictEqual(svc.documentoFiscal(''), null);

  const semNome = await svc.garantirEmbarcadorDoEmitente('tenant-teste', 'teste', { cnpj: '99999999000199', nome: '  ' });
  assert.strictEqual(semNome, null);

  const parsed = parseNfeXml(XML).ok;
  const id = await svc.garantirEmbarcadorDoEmitente('tenant-teste', 'teste', {
    cnpj: parsed.cnpj_emitente,
    nome: parsed.xnome_emit,
    fantasia: parsed.xfant_emit,
    endereco: parsed.xlgr_emit,
    numero: parsed.nro_emit,
    bairro: parsed.xbairro_emit,
    cep: parsed.cep_emit,
    fone: parsed.fone_emit,
  });
  assert.ok(id);
  const deNovo = await svc.garantirEmbarcadorDoEmitente('tenant-teste', 'teste', {
    cnpj: parsed.cnpj_emitente,
    nome: 'Outro nome que não pode gravar',
  });
  assert.strictEqual(deNovo, id);

  const marcado = await svc.garantirEmbarcadorDoEmitente('tenant-teste', 'teste', {
    cnpj: '77777777000177',
    nome: 'Cliente 01',
  });
  assert.strictEqual(marcado, 4);

  await svc.atribuirEmbarcadorSeVazio('tenant-teste', 10, id);
  await svc.atribuirEmbarcadorSeVazio('tenant-teste', 10, 4);
  await svc.atribuirEmbarcadorSeVazio('tenant-teste', 11, id);

  const rows = await pool.query(
    `SELECT "CDCADASTRO", "RZSOCIAL", "ENDERECO", "NRENDERECO", "FGEMBARCADOR", "FGACTIVE"
       FROM "CADASTROGERAL" WHERE "TENANT_ID" = 'tenant-teste' ORDER BY "CDCADASTRO"`
  );
  assert.strictEqual(rows.rows.length, 2);
  assert.strictEqual(String(rows.rows[0].CDCADASTRO), '4');
  assert.strictEqual(rows.rows[0].RZSOCIAL, 'Cliente 01');
  assert.strictEqual(String(rows.rows[0].FGEMBARCADOR).trim(), 'S');
  assert.strictEqual(rows.rows[1].RZSOCIAL, 'Embarcador 01');
  assert.strictEqual(rows.rows[1].ENDERECO, 'Rua Teste');
  assert.strictEqual(Number(rows.rows[1].NRENDERECO), 123);
  assert.strictEqual(String(rows.rows[1].FGEMBARCADOR).trim(), 'S');
  assert.strictEqual(String(rows.rows[1].FGACTIVE).trim(), 'A');

  const lotes = await pool.query(
    `SELECT "CD_LOTE", "CD_EMBARCADOR" FROM "WMS_CROSSDOCK_LOTE" ORDER BY "CD_LOTE"`
  );
  assert.strictEqual(Number(lotes.rows[0].CD_EMBARCADOR), id);
  assert.strictEqual(Number(lotes.rows[1].CD_EMBARCADOR), 4);
});
