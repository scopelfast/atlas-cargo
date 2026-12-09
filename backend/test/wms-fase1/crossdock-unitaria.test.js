'use strict';

/**
 * Fase 1 — testes que não abrem o banco operacional.
 * O pool, se algum módulo carregar, aponta para uma porta fechada.
 */

process.env.DB_HOST = '127.0.0.1';
process.env.DB_SERVER = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_DATABASE = 'atlas_wms_fase1_sem_conexao';
process.env.JWT_SECRET = 'wms-fase1-teste-local';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

const backend = path.join(__dirname, '..', '..');

function ler(rel) {
  return fs.readFileSync(path.join(backend, rel), 'utf8');
}

test('sequência de fase é opcional e só avança um passo quando ligada', () => {
  const { sequenciaAceita, interpretarFlagSequencia, FASES } = require('../../services/wms-crossdock.service');
  assert.deepStrictEqual(FASES, ['RECEBIMENTO', 'SEPARACAO', 'PRE_EMBARQUE', 'EMBARCADO', 'ENCERRADO']);
  assert.strictEqual(sequenciaAceita('RECEBIMENTO', 'RECEBIMENTO'), true);
  assert.strictEqual(sequenciaAceita('RECEBIMENTO', 'SEPARACAO'), true);
  assert.strictEqual(sequenciaAceita('PRE_EMBARQUE', 'EMBARCADO'), true);
  assert.strictEqual(sequenciaAceita('EMBARCADO', 'ENCERRADO'), true);
  assert.strictEqual(sequenciaAceita('RECEBIMENTO', 'EMBARCADO'), false);
  assert.strictEqual(sequenciaAceita('RECEBIMENTO', 'ENCERRADO'), false);
  assert.strictEqual(sequenciaAceita('SEPARACAO', 'RECEBIMENTO'), false);
  assert.strictEqual(interpretarFlagSequencia(true), 'S');
  assert.strictEqual(interpretarFlagSequencia(false), 'N');
  assert.strictEqual(interpretarFlagSequencia(undefined), null);
  assert.strictEqual(interpretarFlagSequencia('talvez'), null);
});

test('crossdock não grava movimento, conferência, carga nem expedição', () => {
  const src = ler('services/wms-crossdock.service.js');
  assert.ok(!src.includes('WMS_MOVIMENTO_ESTOQUE'));
  assert.ok(!src.includes('CONFERENCIA_JSON'));
  assert.ok(!src.includes('confirmarSaida'));
  assert.ok(!/UPDATE\s+"WMS_NFE_ENTRADA"/i.test(src));
  assert.ok(!/UPDATE\s+"WMS_CARGA_PROGRAMADA"/i.test(src));
  assert.ok(!/UPDATE\s+"WMS_EXPEDICAO_CARGA"/i.test(src));
  assert.ok(!/DELETE\s+FROM/i.test(src));
  assert.ok(!src.includes('req.body.tenant'));
  assert.ok(!src.includes('req.query.tenant'));
});

test('encerrar, reabrir, expedição e a fórmula oficial não passaram a ler crossdock', () => {
  const receb = ler('controllers/wms-recebimento.controller.js');
  const persist = receb.slice(
    receb.indexOf('async function persistirEncerramentoDocumento('),
    receb.indexOf('async function encerrarRecebimento(')
  );
  const enc = receb.slice(receb.indexOf('async function encerrarRecebimento('), receb.indexOf('async function reabrirRecebimento('));
  const reab = receb.slice(receb.indexOf('async function reabrirRecebimento('), receb.indexOf('function responderCrossdock('));
  assert.ok(persist.includes("<> 'ENCERRADA'"));
  assert.ok(!persist.includes('WMS_CROSSDOCK'));
  assert.ok(enc.includes('persistirEncerramentoDocumento('));
  assert.ok(!enc.includes('WMS_CROSSDOCK'));
  assert.ok(reab.includes("SET \"ST_RECEBIMENTO\" = 'REABERTA'"));
  assert.ok(!reab.includes('WMS_CROSSDOCK'));

  const exp = ler('controllers/wms-expedicao.controller.js');
  const saida = exp.slice(exp.indexOf('async function confirmarSaida('), exp.indexOf('async function', exp.indexOf('async function confirmarSaida(') + 10));
  assert.ok(saida.includes('validarEstoqueOplParaExpedicao'));
  assert.ok(!saida.includes('CROSSDOCK'));
  assert.ok(!ler('services/wms-movimento-estoque.service.js').includes('CROSSDOCK'));

  const cob = ler('services/wms-opl-cobertura-estoque.service.js');
  const oficial = cob.slice(
    cob.indexOf('async function saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos('),
    cob.indexOf('async function mapReservaOutrosEspelhosOplPorCdProduto(')
  );
  assert.ok(oficial.includes('saldoPorCdProdutoRecebimentoEncerrado('));
  assert.ok(oficial.includes('somaMovimentosPorCdProduto('));
  assert.ok(!oficial.includes('CROSSDOCK'));
});

test('rotas novas ficam atrás de towerAuthAndTenant e o painel existente foi religado', () => {
  const rotas = ler('routes/wms-recebimento.routes.js');
  const auth = rotas.indexOf('router.use(towerAuthAndTenant)');
  assert.ok(auth >= 0);
  for (const trecho of [
    '/crossdock/lotes/:cdLote/nfes',
    '/crossdock/lotes/:cdLote/desvincular-nfes',
    '/crossdock/lotes/:cdLote/carga',
    '/crossdock/lotes/:cdLote/fase',
  ]) {
    const em = rotas.indexOf(trecho);
    assert.ok(em > auth, trecho);
  }
  const html = ler('public/modulos/estoque-recebimento/index.html');
  assert.ok(html.includes('id="painelCrossdock"'));
  assert.ok(!html.includes('id="btnAssociarCargaCrossdock"'));
  assert.ok(html.includes('A saída para o veículo 5.4 fica no Crossdocking, aba Carga.'));
  assert.ok(html.includes('id="crossdockNfesLista"'));
  assert.ok(!html.includes('id="painelCrossdock" style="display: none;"'));
  const js = ler('public/modulos/estoque-recebimento/js/script.js');
  assert.ok(js.includes('var WMS_REC_CROSSDOCK_UI_ENABLED = true;'));
  assert.ok(js.includes('/desvincular-nfes'));
  assert.ok(!js.includes('exigirSequencia'));
  assert.ok(!html.includes('id="btnMudarFaseLote"'));
});

test('o menu do cross-dock libera só o admin e a tela traz memorial nos dois temas', () => {
  const sql = ler('scripts/menu_estoque_crossdock_postgres.sql');
  assert.ok(sql.includes("'estoque-crossdock'"));
  assert.ok(sql.includes("'admin'"));
  assert.ok(!/\bDROP\b/i.test(sql));
  assert.ok(!/\bDELETE\s+FROM\b/i.test(sql));
  const html = ler('public/modulos/estoque-crossdock/index.html');
  assert.ok(html.includes('id="tab-comousar"'));
  assert.ok(html.includes('Como usar'));
  assert.ok(html.includes("html[data-theme='dark'] .cdk-container .filtros-box"));
  assert.ok(html.includes('btn-filtro-limpar'));
  assert.ok(html.includes('btn-filtro-aplicar'));
  assert.ok(html.includes('btn-filtro-novo'));
  assert.ok(html.includes('calculando-overlay'));
  const js = ler('public/modulos/estoque-crossdock/js/script.js');
  assert.ok(js.includes('requestAnimationFrame'));
  assert.ok(js.includes('/api/wms/recebimento/crossdock/lotes'));
  const dash = ler('public/js/dashboard.js');
  assert.ok(dash.includes("'estoque-crossdock': 'package'"));
  const hub = ler('public/modulos/estoque/js/script.js');
  assert.ok(hub.includes("programa: 'estoque-crossdock'"));
});

test('encerrar a carreta reusa o encerramento da NF e não inventa validade', () => {
  const receb = ler('controllers/wms-recebimento.controller.js');
  const fn = receb.slice(receb.indexOf('async function encerrarNotasCarreta('), receb.indexOf('module.exports'));
  assert.ok(fn.includes('persistirEncerramentoDocumento('));
  assert.ok(fn.includes('qCom'));
  assert.ok(fn.includes("=== 'SAIDA'"));
  assert.ok(fn.includes('Não marcada na doca'));
  assert.ok(fn.includes('Marque as notas na doca antes de encerrar.'));
  assert.ok(fn.includes("fase: 'ENCERRADO'"));
  assert.ok(fn.includes("STATUS_CARGA\" = 'CONFERIDA'"));
  assert.ok(fn.includes('listagemSku'));
  assert.ok(!/validade\s*=\s*'/.test(fn));
  const html = ler('public/modulos/estoque-crossdock/index.html');
  assert.ok(html.includes('id="btnEncerrarCarreta"'));
  assert.ok(html.includes('Encerrar notas'));
  assert.ok(!html.includes('Encerrar notas da carreta'));
  assert.ok(html.includes('type="datetime-local" id="novoJanela"'));
  assert.ok(html.includes('id="loteFichaPrev"'));
  assert.ok(!html.includes('id="cargaPrevisao"'));
  const tela = ler('public/modulos/estoque-crossdock/js/script.js');
  assert.ok(tela.includes("textoFicha('loteFichaPrev', fmtDataHora("));
  assert.ok(!tela.includes('cargaPrevisao'));
  const encerrarUi = tela.slice(tela.indexOf('btnEncerrarCarreta'), tela.indexOf('btnLiberar'));
  assert.ok(encerrarUi.includes("showTab('grid')"));
});

test('código do lote numera o dia em 4 dígitos e a centésima carga continua na sequência', () => {
  const { dataCodigoCrossdock, escolherCodigoCrossdock } = require('../../services/wms-crossdock.service');
  const noite = new Date('2026-12-08T01:30:00Z');
  const meiaNoite = new Date('2026-12-08T03:00:00Z');
  assert.strictEqual(dataCodigoCrossdock(noite), '2026-12-07');
  assert.strictEqual(dataCodigoCrossdock(meiaNoite), '2026-12-08');
  assert.strictEqual(escolherCodigoCrossdock([], meiaNoite), 'CDK-2026-12-08-0001');
  const letras = [];
  for (let i = 0; i < 26; i += 1) letras.push('CDK-2026-12-08-' + String.fromCharCode(65 + i));
  letras.push('CDK-2026-12-08-AA', 'CDK-2026-12-07-0001', 'CDK-2026-12-08-0001-EXTRA');
  assert.strictEqual(escolherCodigoCrossdock(letras, meiaNoite), 'CDK-2026-12-08-0001');
  assert.strictEqual(
    escolherCodigoCrossdock(['CDK-2026-12-08-0001', 'CDK-2026-12-08-0003'], meiaNoite),
    'CDK-2026-12-08-0004'
  );
  const cem = [];
  for (let i = 0; i < 100; i += 1) cem.push(escolherCodigoCrossdock(cem, meiaNoite));
  assert.strictEqual(cem[0], 'CDK-2026-12-08-0001');
  assert.strictEqual(cem[99], 'CDK-2026-12-08-0100');
  assert.strictEqual(new Set(cem).size, 100);
  assert.deepStrictEqual(cem.slice().sort(), cem);
  assert.strictEqual(escolherCodigoCrossdock(cem, meiaNoite), 'CDK-2026-12-08-0101');
  assert.strictEqual(
    escolherCodigoCrossdock(['cdk-2026-12-08-0099'], meiaNoite),
    'CDK-2026-12-08-0100'
  );
});

test('script da fase 1 é aditivo e não apaga estrutura', () => {
  const sql = ler('scripts/adicionar_wms_crossdock_fase1_postgres.sql');
  assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS "CD_CARGA"'));
  assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS "FG_EXIGIR_SEQUENCIA"'));
  assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS "DH_DESVINCULO"'));
  assert.ok(sql.includes('uk_wms_crossdock_nfe_lote_aberto'));
  assert.ok(!/\bDROP\b/i.test(sql));
  assert.ok(!/\bRENAME\b/i.test(sql));
  assert.ok(!/\bDELETE\s+FROM\b/i.test(sql));
  assert.ok(!/\bTRUNCATE\b/i.test(sql));
});
