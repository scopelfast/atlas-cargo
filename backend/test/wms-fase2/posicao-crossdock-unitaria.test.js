'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_DATABASE = 'atlas_wms_fase2_unit';
process.env.DB_SERVER = '';

const {
  agregarConferenciaVinculada,
  aplicarClassificacaoCrossdock,
} = require('../../services/wms-posicao-crossdock.service');
const { buildPosicaoEstoqueHtml } = require('../../services/wms-relatorio-posicao-estoque-html.service');
const { linhasParaCsv } = require('../../services/wms-relatorio-posicao-estoque.service');

const raiz = path.join(__dirname, '..', '..');

function corpoFuncao(arquivo, assinatura, proxima) {
  const src = fs.readFileSync(path.join(raiz, arquivo), 'utf8');
  const ini = src.indexOf(assinatura);
  assert.ok(ini >= 0, assinatura);
  const fim = proxima ? src.indexOf(proxima, ini + assinatura.length) : src.length;
  assert.ok(fim > ini);
  return src.slice(ini, fim);
}

test('a fórmula oficial de saldo não conhece cross-dock', () => {
  const corpo = corpoFuncao(
    'services/wms-opl-cobertura-estoque.service.js',
    'async function saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos(',
    'async function mapReservaOutrosEspelhosOplPorCdProduto('
  );
  assert.strictEqual(corpo.includes('CROSSDOCK'), false);
  assert.strictEqual(corpo.includes('qtd > 0'), false);
  assert.ok(corpo.includes('saldoPorCdProdutoRecebimentoEncerrado('));
  assert.ok(corpo.includes('somaMovimentosPorCdProduto('));
});

test('a consulta da posição soma a conferência numérica e mantém saldo e reserva', () => {
  const src = fs.readFileSync(
    path.join(raiz, 'services', 'wms-relatorio-posicao-estoque.service.js'),
    'utf8'
  );
  const ini = src.indexOf('const sql = `');
  const fim = src.indexOf('`;', ini);
  const sql = src.slice(ini, fim);
  assert.strictEqual(sql.includes('CROSSDOCK'), false);
  assert.strictEqual(sql.includes('WMS_ENDERECO'), false);
  assert.strictEqual(sql.includes('AND qtd > 0'), false);
  assert.ok(sql.includes('WHERE cd_produto IS NOT NULL'));
  assert.ok(sql.includes('(COALESCE(es.qtd_entrada_sku, 0) + COALESCE(m.qtd_mov, 0)) AS "QTD_SALDO_SKU"'));
  assert.ok(sql.includes('SUM("QTD_RESERVADA")'));
});

test('a mesma NF em dois lotes conta a quantidade uma vez', () => {
  const detalhes = agregarConferenciaVinculada([
    { CD_NFE: 7, ORD: 1, CD_DONO: 1, CD_PRODUTO: 10, LOTE: 'L1', VALIDADE: '2026-12-01', QTD: 10, CODIGOS: ['CDK-A', 'CDK-B'] },
    { CD_NFE: 7, ORD: 1, CD_DONO: 1, CD_PRODUTO: 10, LOTE: 'L1', VALIDADE: '2026-12-01', QTD: 10, CODIGOS: ['CDK-B'] },
  ]);
  assert.strictEqual(detalhes.length, 1);
  assert.strictEqual(detalhes[0].QTD, 10);
  assert.deepStrictEqual(detalhes[0].LOTES, ['CDK-A', 'CDK-B']);
});

test('dois donos e o mesmo SKU não se misturam', () => {
  const linhas = aplicarClassificacaoCrossdock(
    [
      { CD_DONO: 1, CD_PRODUTO: 10, LOTE: 'L1', VALIDADE: '2026-12-01', QTD_SALDO_SKU: 10, QTD_RESERVA_SKU: 2, QTD_DISPONIVEL_SKU: 8 },
      { CD_DONO: 2, CD_PRODUTO: 10, LOTE: 'L1', VALIDADE: '2026-12-01', QTD_SALDO_SKU: 4, QTD_RESERVA_SKU: 0, QTD_DISPONIVEL_SKU: 4 },
    ],
    [
      { CD_DONO: 1, CD_PRODUTO: 10, LOTE: 'L1', VALIDADE: '2026-12-01', QTD: 10, LOTES: ['CDK-1'] },
      { CD_DONO: 2, CD_PRODUTO: 10, LOTE: 'L1', VALIDADE: '2026-12-01', QTD: 4, LOTES: ['CDK-2'] },
    ],
    []
  );
  assert.strictEqual(linhas[0].QTD_CROSSDOCK_SKU, 10);
  assert.strictEqual(linhas[0].CROSSDOCK_LOTES_SKU, 'CDK-1');
  assert.strictEqual(linhas[0].QTD_SALDO_SKU, 10);
  assert.strictEqual(linhas[0].QTD_DISPONIVEL_SKU, 8);
  assert.strictEqual(linhas[1].QTD_CROSSDOCK_SKU, 4);
  assert.strictEqual(linhas[1].CROSSDOCK_LOTES_SKU, 'CDK-2');
  assert.strictEqual(linhas[1].QTD_DISPONIVEL_SKU, 4);
});

test('o mesmo SKU em lotes de validade diferentes guarda o lote de cross-dock de cada linha', () => {
  const linhas = aplicarClassificacaoCrossdock(
    [
      { CD_DONO: 1, CD_PRODUTO: 10, LOTE: 'A', VALIDADE: '2026-01-01', QTD_SALDO_SKU: 15, QTD_RESERVA_SKU: 0, QTD_DISPONIVEL_SKU: 15 },
      { CD_DONO: 1, CD_PRODUTO: 10, LOTE: 'B', VALIDADE: '2026-06-01', QTD_SALDO_SKU: 15, QTD_RESERVA_SKU: 0, QTD_DISPONIVEL_SKU: 15 },
    ],
    [
      { CD_DONO: 1, CD_PRODUTO: 10, LOTE: 'A', VALIDADE: '2026-01-01', QTD: 6, LOTES: ['CDK-A'] },
      { CD_DONO: 1, CD_PRODUTO: 10, LOTE: 'B', VALIDADE: '2026-06-01', QTD: 9, LOTES: ['CDK-B'] },
    ],
    [{ CD_DONO: 1, CD_PRODUTO: 10, QTD: 3 }]
  );
  assert.strictEqual(linhas[0].QTD_CROSSDOCK, 6);
  assert.strictEqual(linhas[0].CROSSDOCK_LOTES, 'CDK-A');
  assert.strictEqual(linhas[1].QTD_CROSSDOCK, 9);
  assert.strictEqual(linhas[1].CROSSDOCK_LOTES, 'CDK-B');
  assert.strictEqual(linhas[0].QTD_CROSSDOCK_SKU, 15);
  assert.strictEqual(linhas[0].QTD_EXPEDIDA_SKU, 3);
  assert.strictEqual(linhas[0].QTD_SALDO_SKU, 15);
  assert.strictEqual(linhas[0].QTD_DISPONIVEL_SKU, 15);
});

test('quantidade zero ou negativa da conferência não vira cross-dock', () => {
  const detalhes = agregarConferenciaVinculada([
    { CD_NFE: 1, ORD: 1, CD_DONO: 1, CD_PRODUTO: 10, LOTE: '', VALIDADE: '', QTD: 0, CODIGOS: ['CDK'] },
    { CD_NFE: 1, ORD: 2, CD_DONO: 1, CD_PRODUTO: 10, LOTE: '', VALIDADE: '', QTD: -2, CODIGOS: ['CDK'] },
  ]);
  assert.strictEqual(detalhes.length, 0);
});

test('HTML e CSV mostram a classificação sem trocar o saldo', () => {
  const linha = {
    CD_DONO: 1,
    NM_DONO: 'Dono A',
    CD_PRODUTO: 10,
    CODIGO_PRODUTO: 'SKU1',
    NM_PRODUTO: 'Item',
    LOTE: 'L1',
    VALIDADE: '2026-12-01',
    VALIDADE_BR: '01/12/2026',
    QTD_ENTRADA: 10,
    QTD_ENTRADA_SKU: 10,
    QTD_SAIDA_SKU: 0,
    QTD_RESERVA_SKU: 2,
    QTD_SALDO_SKU: 10,
    QTD_DISPONIVEL_SKU: 8,
    QTD_CROSSDOCK: 10,
    QTD_CROSSDOCK_SKU: 10,
    CROSSDOCK_LOTES: 'CDK-1',
    CROSSDOCK_LOTES_SKU: 'CDK-1',
    QTD_EXPEDIDA_SKU: 0,
  };
  const html = buildPosicaoEstoqueHtml({
    linhas: [linha],
    avisos: [],
    geradoEm: '2026-12-03T12:00:00.000Z',
    filtroDonoLabel: '1 — Dono A',
  });
  assert.ok(html.includes('Cross-dock'));
  assert.ok(html.includes('CDK-1'));
  assert.ok(html.includes('Disp.'));
  assert.ok(html.includes('data-theme'));
  assert.ok(html.includes('@media screen and (max-width: 800px)'));
  const csv = linhasParaCsv([linha]);
  const cab = csv.split('\n')[0].split(';');
  assert.strictEqual(cab[cab.length - 1], 'DIVERGENCIA_ENDERECAMENTO');
  assert.strictEqual(cab[cab.length - 2], 'QTD_SEM_ENDERECO');
  assert.strictEqual(cab[cab.length - 3], 'QTD_ENDERECADA');
  assert.strictEqual(cab[cab.length - 4], 'ENDERECOS');
  assert.strictEqual(cab.indexOf('QTD_SALDO_SKU') < cab.indexOf('QTD_CROSSDOCK'), true);
  assert.strictEqual(cab.indexOf('QTD_CROSSDOCK') < cab.indexOf('ENDERECOS'), true);
  assert.strictEqual(cab.indexOf('QTD_EXPEDIDA_SKU') < cab.indexOf('ENDERECOS'), true);
  assert.ok(csv.includes('10;8;10;10;CDK-1;0') || csv.includes(';10;10;CDK-1;0'));
});

test('sem cross-dock o HTML não inventa lote', () => {
  const html = buildPosicaoEstoqueHtml({
    linhas: [{
      CD_DONO: 1,
      NM_DONO: 'Dono A',
      CD_PRODUTO: 10,
      CODIGO_PRODUTO: 'SKU1',
      NM_PRODUTO: 'Item',
      LOTE: 'L1',
      VALIDADE: '2026-12-01',
      QTD_ENTRADA: 5,
      QTD_ENTRADA_SKU: 5,
      QTD_SAIDA_SKU: 0,
      QTD_RESERVA_SKU: 0,
      QTD_SALDO_SKU: 5,
      QTD_DISPONIVEL_SKU: 5,
      QTD_CROSSDOCK: 0,
      QTD_CROSSDOCK_SKU: 0,
      CROSSDOCK_LOTES: '',
      CROSSDOCK_LOTES_SKU: '',
      QTD_EXPEDIDA_SKU: 0,
    }],
    avisos: [],
    geradoEm: '2026-12-03T12:00:00.000Z',
  });
  assert.strictEqual(html.includes('>Cross-dock'), false);
  assert.ok(html.includes('Disp.'));
  assert.ok(html.includes('>5<'));
});
