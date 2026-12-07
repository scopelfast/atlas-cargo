'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_DATABASE = 'atlas_wms_fase5_unit';
process.env.DB_SERVER = '';

const { buildPosicaoEstoqueHtml } = require('../../services/wms-relatorio-posicao-estoque-html.service');
const { linhasParaCsv } = require('../../services/wms-relatorio-posicao-estoque.service');

const raiz = path.join(__dirname, '..', '..');

function ler(rel) {
  return fs.readFileSync(path.join(raiz, rel), 'utf8');
}

function corpo(arquivo, assinatura, proxima) {
  const src = ler(arquivo);
  const ini = src.indexOf(assinatura);
  assert.ok(ini >= 0, assinatura);
  const fim = proxima ? src.indexOf(proxima, ini + assinatura.length) : src.length;
  assert.ok(fim > ini, proxima);
  return src.slice(ini, fim);
}

test('a fórmula oficial não passa a citar endereço nem ocupação', () => {
  const saldo = corpo(
    'services/wms-opl-cobertura-estoque.service.js',
    'async function saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos(',
    'async function mapReservaOutrosEspelhosOplPorCdProduto('
  );
  const soma = corpo(
    'services/wms-opl-cobertura-estoque.service.js',
    'async function somaMovimentosPorCdProduto(',
    'async function saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos('
  );
  for (const corpoFn of [saldo, soma]) {
    assert.strictEqual(corpoFn.includes('WMS_OCUPACAO_ENDERECO'), false);
    assert.strictEqual(corpoFn.includes('WMS_MOVIMENTO_ENDERECO'), false);
    assert.strictEqual(corpoFn.includes('WMS_ENDERECO'), false);
    assert.strictEqual(corpoFn.includes('qtd > 0'), false);
  }
  assert.ok(saldo.includes('saldoPorCdProdutoRecebimentoEncerrado('));
  assert.ok(saldo.includes('somaMovimentosPorCdProduto('));
  assert.ok(soma.includes('WMS_MOVIMENTO_ESTOQUE'));
});

test('a consulta da posição não soma ocupação no saldo', () => {
  const src = ler('services/wms-relatorio-posicao-estoque.service.js');
  const ini = src.indexOf('const sql = `');
  const fim = src.indexOf('`;', ini);
  const sql = src.slice(ini, fim);
  assert.strictEqual(sql.includes('WMS_OCUPACAO_ENDERECO'), false);
  assert.strictEqual(sql.includes('WMS_MOVIMENTO_ENDERECO'), false);
  assert.strictEqual(sql.includes('WMS_ENDERECO'), false);
  assert.ok(sql.includes('(COALESCE(es.qtd_entrada_sku, 0) + COALESCE(m.qtd_mov, 0)) AS "QTD_SALDO_SKU"'));
  const csv = linhasParaCsv([{
    CD_DONO: 1,
    QTD_SALDO_SKU: 8,
    QTD_DISPONIVEL_SKU: 8,
    QTD_RESERVA_SKU: 0,
    ENDERECOS: 'A-01',
    QTD_ENDERECADA: 3,
    QTD_SEM_ENDERECO: 5,
    DIVERGENCIA_ENDERECAMENTO: 'N',
  }]);
  const cab = csv.split('\n')[0].split(';');
  assert.strictEqual(cab[cab.length - 4], 'ENDERECOS');
  assert.strictEqual(cab[cab.length - 3], 'QTD_ENDERECADA');
  assert.strictEqual(cab[cab.length - 2], 'QTD_SEM_ENDERECO');
  assert.strictEqual(cab[cab.length - 1], 'DIVERGENCIA_ENDERECAMENTO');
  assert.ok(cab.indexOf('QTD_SALDO_SKU') < cab.indexOf('QTD_ENDERECADA'));
  assert.ok(csv.includes('3;5;N'));
});

test('o selo mostra endereçada, sem endereço e divergência sem esconder o saldo', () => {
  const html = buildPosicaoEstoqueHtml({
    linhas: [{
      CD_DONO: 1,
      NM_DONO: 'Dono',
      CD_PRODUTO: 10,
      CODIGO_PRODUTO: 'SKU',
      NM_PRODUTO: 'Item',
      LOTE: 'L1',
      VALIDADE: '2026-12-01',
      QTD_ENTRADA: 6,
      QTD_ENTRADA_SKU: 6,
      QTD_SAIDA_SKU: 0,
      QTD_RESERVA_SKU: 1,
      QTD_SALDO_SKU: 6,
      QTD_DISPONIVEL_SKU: 5,
      QTD_ENDERECADA: 10,
      QTD_SEM_ENDERECO: -4,
      DIVERGENCIA_ENDERECAMENTO: 'S',
    }],
    avisos: [],
    geradoEm: '2026-12-03T12:00:00.000Z',
  });
  assert.ok(html.includes('Endereçada'));
  assert.ok(html.includes('Sem endereço'));
  assert.ok(html.includes('Divergência'));
  assert.ok(html.includes('Saldo'));
  assert.ok(html.includes('sku-badge-div'));
  assert.ok(html.includes('#0f172a'));
  assert.ok(html.includes('#7f1d1d'));
  assert.ok(html.includes('data-theme'));
});

test('o script de ocupação é aditivo e a rota usa o tenant da sessão', () => {
  const sql = ler('scripts/adicionar_wms_ocupacao_endereco_postgres.sql');
  assert.strictEqual(/\bDROP\b/i.test(sql), false);
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS "WMS_OCUPACAO_ENDERECO"'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS "WMS_MOVIMENTO_ENDERECO"'));
  assert.ok(sql.includes('uk_wms_ocupacao_endereco_chave'));
  assert.ok(sql.includes('uk_wms_mov_endereco_tenant_idem'));
  const alters = sql.split('\n').filter((l) => l.includes('ALTER TABLE "WMS_ENDERECO" ADD COLUMN'));
  assert.ok(alters.length >= 8);
  for (const linha of alters) assert.strictEqual(linha.includes('NOT NULL'), false);
  const ctrl = ler('controllers/wms-ocupacao-endereco.controller.js');
  assert.ok(ctrl.includes('tenantIdForRequest(req)'));
  assert.strictEqual(ctrl.includes('req.body.TENANT_ID'), false);
  assert.strictEqual(ctrl.includes('req.body.tenantId'), false);
  assert.strictEqual(ctrl.includes('req.query.tenant'), false);
  const routes = ler('routes/wms-ocupacao-endereco.routes.js');
  assert.ok(routes.indexOf('router.use(towerAuthAndTenant)') < routes.indexOf("router.post('/wms/ocupacao/alocar'"));
  assert.ok(routes.includes("router.post('/wms/ocupacao/retirar'"));
  assert.ok(routes.includes("router.get('/wms/ocupacao'"));
  assert.ok(routes.includes("router.get('/wms/enderecos/:id/ocupacao'"));
  const tela = ler('public/modulos/estoque-enderecos/index.html');
  assert.ok(tela.includes('id="endTipo"'));
  assert.ok(tela.includes('id="endSituacao"'));
  assert.ok(tela.includes('id="endCapacidade"'));
  assert.ok(tela.includes('id="endMonoproduto"'));
  assert.ok(tela.includes('id="endMonolote"'));
  assert.ok(tela.includes('id="endBarras"'));
  assert.ok(tela.includes('#0f172a'));
});
