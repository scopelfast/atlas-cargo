'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_DATABASE = 'atlas_wms_acond_unit';
process.env.DB_SERVER = '';

const raiz = path.join(__dirname, '..', '..');

function ler(rel) {
  return fs.readFileSync(path.join(raiz, rel), 'utf8');
}

test('a chave do acondicionamento é NF, item, endereço e lote', () => {
  const svc = require('../../services/wms-acondicionamento.service');
  assert.strictEqual(svc.montarChaveAcondicionamento(12, '3', 90, 'L1'), '12_3_90_L1');
  assert.strictEqual(svc.montarChaveAcondicionamento(12, '3', 90, ''), '12_3_90_UNICO');
  assert.strictEqual(svc.montarChaveAcondicionamento(12, '3', 90, null), '12_3_90_UNICO');
});

test('as rotas novas passam pelo tenant e não gravam saldo', () => {
  const ocup = ler('routes/wms-ocupacao-endereco.routes.js');
  const acond = ler('routes/wms-acondicionamento.routes.js');
  assert.ok(ocup.indexOf('router.use(towerAuthAndTenant)') < ocup.indexOf("router.get('/wms/ocupacao/sugestao'"));
  assert.ok(ocup.includes("router.post('/wms/ocupacao/alocar'"));
  assert.ok(acond.indexOf('router.use(towerAuthAndTenant)') < acond.indexOf("router.get('/wms/acondicionamento/pendentes'"));
  const tela = ler('public/modulos/estoque-acondicionamento/js/script.js');
  assert.ok(tela.includes("String(l.CD_NFE) + '_' + String(l.nItem) + '_' + String(posicaoEscolhida.CD_ENDERECO) + '_' + loteChave"));
  assert.ok(tela.includes('REF_CD_NFE: l.CD_NFE'));
  assert.ok(tela.includes("'/api/wms/ocupacao/alocar'"));
  const receb = ler('public/modulos/estoque-recebimento/js/script.js');
  assert.ok(receb.includes('btnAcondicionarRecebimento'));
  const iniEnc = receb.indexOf('function encerrarRecebimentoDoc');
  const fimEnc = receb.indexOf('\n  function ', iniEnc + 10);
  const encerrar = receb.slice(iniEnc, fimEnc);
  assert.strictEqual(encerrar.includes('ocupacao/alocar'), false);
  assert.strictEqual(ler('services/wms-nfe-xml-parse.service.js').includes('acondicionamento'), false);
});

test('a cena 3D leva lote, validade e as duas datas', () => {
  const cena = ler('services/wms-endereco.service.js');
  const ini = cena.indexOf('async function cenaDeposito');
  const fim = cena.indexOf('module.exports', ini);
  const corpo = cena.slice(ini, fim);
  assert.ok(corpo.includes('NULLIF(TRIM(o."LOTE"), \'\') AS "LOTE"'));
  assert.ok(corpo.includes('to_char(o."VALIDADE"'));
  assert.ok(corpo.includes('DT_ENTRADA_POSICAO'));
  assert.ok(corpo.includes('DH_REGISTRO'));
  assert.ok(corpo.includes('DT_ENTRADA_ARMAZEM'));
  const visao = ler('public/modulos/estoque-enderecos/js/visao3d.js');
  assert.ok(visao.includes('corDoCubo'));
  assert.ok(visao.includes('laranja'));
  assert.ok(visao.includes('Entrada na posição'));
  assert.ok(visao.includes('Lote '));
});
