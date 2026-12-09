'use strict';

/**
 * Fase 3 — coletor e sugestão FEFO, sem banco operacional.
 * O pool, se algum módulo carregar, aponta para uma porta fechada.
 */

process.env.DB_HOST = '127.0.0.1';
process.env.DB_SERVER = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_DATABASE = 'atlas_wms_fase3_sem_conexao';
process.env.JWT_SECRET = 'wms-fase3-teste-local';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

const backend = path.join(__dirname, '..', '..');
const leitura = require('../../public/js/wms-coletor-leitura.js');
const { montarSugestaoFefo, MENSAGEM_BASE } = require('../../services/wms-fefo-sugestao.service');
const { resolverCodigoColetor } = require('../../services/wms-coletor-codigo.service');

function ler(rel) {
  return fs.readFileSync(path.join(backend, rel), 'utf8');
}

function entre(src, inicio, fim) {
  const i = src.indexOf(inicio);
  const j = src.indexOf(fim, i + inicio.length);
  assert.ok(i >= 0 && j > i, inicio);
  return src.slice(i, j);
}

function linha(extra) {
  return {
    CD_DONO: 1,
    CD_PRODUTO: 10,
    QTD_RESERVA_SKU: 0,
    QTD_SAIDA_SKU: 0,
    SEM_ENTRADA_ENCERRADA: false,
    ORIGEM_INVENTARIO: false,
    ORIGEM_TRANSFERENCIA: false,
    ...extra,
  };
}

test('a leitura escolhe o item e não devolve quantidade para gravar', () => {
  const conf = leitura.escolherConferencia(
    [
      { nItem: '1', cProd: 'FORN', codigoProduto: '', qtdRecebida: '' },
      { nItem: '2', cProd: '789100', codigoProduto: '', qtdRecebida: '4' },
      { nItem: '3', cProd: '789100', codigoProduto: 'SKU-1', qtdRecebida: '' },
    ],
    '789100',
    { codigoEstoque: 'SKU-1', codigoBarras: '789100', codigosRelacionados: ['SKU-1', '789100'], cdProduto: 10 }
  );
  assert.strictEqual(conf.nItem, '3');
  assert.deepStrictEqual(conf.nItems, ['2', '3']);
  assert.strictEqual(conf.preencher, false);
  assert.strictEqual(conf.conflito, false);
  assert.ok(!Object.prototype.hasOwnProperty.call(conf, 'qtdRecebida'));

  const vazio = leitura.escolherConferencia(
    [{ nItem: '8', cProd: '789100', codigoProduto: '', qtdRecebida: '1', lote: 'NAO-MEXER' }],
    '789100',
    { codigoEstoque: 'SKU-1', codigosRelacionados: ['SKU-1', '789100'] }
  );
  assert.strictEqual(vazio.nItem, '8');
  assert.strictEqual(vazio.preencher, true);

  const conflito = leitura.escolherConferencia(
    [{ nItem: '4', cProd: '789100', codigoProduto: 'OUTRO', qtdRecebida: '' }],
    '789100',
    { codigoEstoque: 'SKU-1', codigosRelacionados: ['SKU-1', '789100'] }
  );
  assert.strictEqual(conflito.nItem, null);
  assert.strictEqual(conflito.conflito, true);

  const pick = leitura.escolherPicking(
    [
      { cdOplItem: 5, codOl: 'OL-9', cdProduto: 10, qtColetada: 3 },
      { cdOplItem: 6, codOl: 'OUTRO', cdProduto: 11, qtColetada: 1 },
    ],
    '789100',
    { cdProduto: 10, codigoEstoque: 'SKU-1', codigosRelacionados: ['SKU-1'] }
  );
  assert.deepStrictEqual(pick.cdOplItems, ['5']);
  assert.strictEqual(JSON.stringify(pick).includes('qtColetada'), false);
});

test('leitura repetida no mesmo código não é aceita de novo', () => {
  const primeira = leitura.avaliarLeituraRepetida({ codigo: '', em: 0, emCurso: false }, '789100', 1000, 600);
  assert.strictEqual(primeira.aceitar, true);
  const seguida = leitura.avaliarLeituraRepetida(primeira.estado, '789100', 1200, 600);
  assert.strictEqual(seguida.aceitar, false);
  assert.strictEqual(seguida.motivo, 'em-curso');
  const emCurso = leitura.avaliarLeituraRepetida(primeira.estado, '789100', 5000, 600);
  assert.strictEqual(emCurso.aceitar, false);
  assert.strictEqual(emCurso.motivo, 'em-curso');
  const outro = leitura.avaliarLeituraRepetida(primeira.estado, '789200', 1100, 600);
  assert.strictEqual(outro.aceitar, true);
  const concluida = leitura.concluirLeitura(primeira.estado, 2000);
  assert.strictEqual(concluida.emCurso, false);
  const depois = leitura.avaliarLeituraRepetida(concluida, '789100', 2500, 600);
  assert.strictEqual(depois.aceitar, false);
  assert.strictEqual(depois.motivo, 'repetida');
  const liberada = leitura.avaliarLeituraRepetida(concluida, '789100', 2700, 600);
  assert.strictEqual(liberada.aceitar, true);
  const vazio = leitura.avaliarLeituraRepetida(concluida, '   ', 3000, 600);
  assert.strictEqual(vazio.aceitar, false);
  assert.strictEqual(vazio.motivo, 'vazio');
});

test('FEFO sugere a validade mais curta com lote e saldo, e recusa dado incompleto', () => {
  const ref = { dataReferencia: '2026-01-01' };
  const cheia = montarSugestaoFefo(
    [
      linha({ VALIDADE: '2026-08-01', LOTE: 'LONGO', QTD_ENTRADA: 5, QTD_SALDO_SKU: 10 }),
      linha({ VALIDADE: '2026-01-15', LOTE: 'CURTO', QTD_ENTRADA: 5, QTD_SALDO_SKU: 10 }),
      linha({ CD_DONO: 2, VALIDADE: '2025-01-01', LOTE: 'OUTRO-DONO', QTD_ENTRADA: 9, QTD_SALDO_SKU: 9 }),
      linha({ CD_PRODUTO: 99, VALIDADE: '2025-01-01', LOTE: 'OUTRO-SKU', QTD_ENTRADA: 9, QTD_SALDO_SKU: 9 }),
    ],
    1,
    10,
    ref
  );
  assert.strictEqual(cheia.confiavel, true);
  assert.strictEqual(cheia.validade, '2026-01-15');
  assert.strictEqual(cheia.validadeBr, '15/01/2026');
  assert.deepStrictEqual(
    cheia.lotes.map((l) => [l.ordem, l.lote, l.qtdDisponivel]),
    [
      [1, 'CURTO', 5],
      [2, 'LONGO', 5],
    ]
  );
  assert.ok(cheia.lotes.every((l) => l.qtdDisponivel <= 10));
  assert.ok(cheia.aviso.includes('Não seleciona'));
  assert.strictEqual(JSON.stringify(cheia).includes('OUTRO-DONO'), false);
  assert.strictEqual(JSON.stringify(cheia).includes('OUTRO-SKU'), false);

  const consumida = montarSugestaoFefo(
    [
      linha({ VALIDADE: '2026-01-15', LOTE: 'CURTO', QTD_ENTRADA: 5, QTD_SALDO_SKU: 3 }),
      linha({ VALIDADE: '2026-08-01', LOTE: 'LONGO', QTD_ENTRADA: 5, QTD_SALDO_SKU: 3 }),
    ],
    1,
    10,
    ref
  );
  assert.strictEqual(consumida.confiavel, true);
  assert.strictEqual(consumida.validade, '2026-08-01');
  assert.strictEqual(consumida.lotes[0].lote, 'LONGO');
  assert.strictEqual(consumida.lotes[0].qtdEstimada, 3);
  assert.strictEqual(JSON.stringify(consumida.lotes).includes('CURTO'), false);

  const empate = montarSugestaoFefo(
    [
      linha({ VALIDADE: '2026-03-01', LOTE: 'B', QTD_ENTRADA: 4, QTD_SALDO_SKU: 8 }),
      linha({ VALIDADE: '2026-03-01', LOTE: 'A', QTD_ENTRADA: 4, QTD_SALDO_SKU: 8 }),
    ],
    1,
    10,
    ref
  );
  assert.deepStrictEqual(
    empate.lotes.map((l) => l.lote),
    ['A', 'B']
  );

  const semValidade = montarSugestaoFefo(
    [linha({ VALIDADE: '', LOTE: 'L1', QTD_ENTRADA: 4, QTD_SALDO_SKU: 4 })],
    1,
    10,
    ref
  );
  assert.strictEqual(semValidade.confiavel, true);
  assert.strictEqual(semValidade.validade, null);
  assert.strictEqual(semValidade.lotes.length, 1);
  assert.strictEqual(semValidade.lotes[0].lote, 'L1');
  assert.strictEqual(semValidade.lotes[0].ordem, 1);
  assert.strictEqual(semValidade.lotes[0].semValidade, true);
  assert.strictEqual(semValidade.lotes[0].qtdDisponivel, 4);
  assert.ok(semValidade.aviso.includes('não fica à frente'));

  const semLote = montarSugestaoFefo(
    [linha({ VALIDADE: '2026-04-01', LOTE: '', QTD_ENTRADA: 4, QTD_SALDO_SKU: 4 })],
    1,
    10,
    ref
  );
  assert.strictEqual(semLote.confiavel, false);
  assert.ok(semLote.mensagem.includes('sem lote'));
  assert.strictEqual(semLote.validade, null);

  const semSaldo = montarSugestaoFefo(
    [linha({ VALIDADE: '2026-04-01', LOTE: 'L0', QTD_ENTRADA: 5, QTD_SALDO_SKU: 0 })],
    1,
    10,
    ref
  );
  assert.strictEqual(semSaldo.confiavel, false);
  assert.ok(semSaldo.mensagem.includes('Nenhum lote com saldo estimado'));
  assert.strictEqual(JSON.stringify(semSaldo).includes('L0'), false);

  const ilegivel = montarSugestaoFefo(
    [linha({ VALIDADE: '13/40/2026', LOTE: 'LX', QTD_ENTRADA: 2, QTD_SALDO_SKU: 2 })],
    1,
    10,
    ref
  );
  assert.strictEqual(ilegivel.confiavel, false);
  assert.ok(ilegivel.mensagem.includes('não pôde ser lida'));
  assert.strictEqual(JSON.stringify(ilegivel).includes('13/40/2026'), false);

  const hoje = { dataReferencia: '2026-12-03' };
  const vencido = montarSugestaoFefo(
    [
      linha({ VALIDADE: '2026-01-01', LOTE: 'VELHO', QTD_ENTRADA: 5, QTD_SALDO_SKU: 10 }),
      linha({ VALIDADE: '2027-06-01', LOTE: 'NOVO', QTD_ENTRADA: 5, QTD_SALDO_SKU: 10 }),
    ],
    1,
    10,
    hoje
  );
  assert.strictEqual(vencido.confiavel, true);
  assert.deepStrictEqual(
    vencido.lotes.map((l) => l.lote),
    ['NOVO']
  );
  assert.strictEqual(vencido.lotes[0].qtdDisponivel, 5);
  assert.strictEqual(JSON.stringify(vencido.lotes).includes('VELHO'), false);
  assert.ok(vencido.aviso.includes('vencido'));

  const soVencido = montarSugestaoFefo(
    [linha({ VALIDADE: '2020-01-01', LOTE: 'VELHO', QTD_ENTRADA: 4, QTD_SALDO_SKU: 4 })],
    1,
    10,
    hoje
  );
  assert.strictEqual(soVencido.confiavel, false);
  assert.ok(soVencido.mensagem.includes('vencidos'));
  assert.deepStrictEqual(soVencido.lotes, []);

  const misto = montarSugestaoFefo(
    [
      linha({ VALIDADE: '', LOTE: 'SEM', QTD_ENTRADA: 4, QTD_SALDO_SKU: 8 }),
      linha({ VALIDADE: '2027-03-01', LOTE: 'COM', QTD_ENTRADA: 4, QTD_SALDO_SKU: 8 }),
    ],
    1,
    10,
    hoje
  );
  assert.deepStrictEqual(
    misto.lotes.map((l) => [l.ordem, l.lote, l.semValidade, l.qtdDisponivel]),
    [
      [1, 'COM', false, 4],
      [2, 'SEM', true, 4],
    ]
  );
  const somaMisto = misto.lotes.reduce((s, l) => s + l.qtdDisponivel, 0);
  assert.ok(somaMisto <= 8);

  const limitado = montarSugestaoFefo(
    [
      linha({
        VALIDADE: '2027-02-01',
        LOTE: 'A',
        QTD_ENTRADA: 5,
        QTD_SALDO_SKU: 10,
        QTD_RESERVA_SKU: 6,
        QTD_DISPONIVEL_SKU: 4,
      }),
      linha({
        VALIDADE: '2027-09-01',
        LOTE: 'B',
        QTD_ENTRADA: 5,
        QTD_SALDO_SKU: 10,
        QTD_RESERVA_SKU: 6,
        QTD_DISPONIVEL_SKU: 4,
      }),
    ],
    1,
    10,
    hoje
  );
  const somaLimitada = limitado.lotes.reduce((s, l) => s + l.qtdDisponivel, 0);
  assert.ok(somaLimitada <= 4);
  assert.strictEqual(limitado.lotes[0].lote, 'A');
  assert.strictEqual(limitado.lotes[0].qtdDisponivel, 4);
  assert.strictEqual(limitado.lotes.length, 1);
});

test('código de barras ambíguo não escolhe produto e código desconhecido não grava', async () => {
  const consultas = [];
  const db = {
    query: async (sql) => {
      consultas.push(sql);
      if (sql.includes('"CODIGO_BARRAS"')) {
        return {
          rows: [
            { CD_PRODUTO: 1, CODIGO: 'A', NOME: 'A', CODIGO_BARRAS: '789' },
            { CD_PRODUTO: 2, CODIGO: 'B', NOME: 'B', CODIGO_BARRAS: '789' },
          ],
        };
      }
      throw new Error('não deveria consultar outra tabela');
    },
  };
  const ambiguo = await resolverCodigoColetor(db, 'tenant-a', 1, '789');
  assert.strictEqual(ambiguo.status, 409);
  assert.strictEqual(ambiguo.body.ambiguo, true);
  assert.ok(ambiguo.body.error.includes('Nada foi gravado'));
  assert.strictEqual(consultas.length, 1);
  assert.ok(!/insert|update|delete/i.test(consultas[0]));

  const vazio = {
    query: async () => {
      throw new Error('não consulta sem código');
    },
  };
  const semCodigo = await resolverCodigoColetor(vazio, 'tenant-a', 1, '  ');
  assert.strictEqual(semCodigo.status, 400);

  const nenhum = {
    query: async (sql) => {
      if (sql.includes('"CODIGO_BARRAS"')) return { rows: [] };
      if (sql.includes('MASCARA_CODIGO_PRODUTO')) return { rows: [{ mask: null }] };
      return { rows: [] };
    },
  };
  const ausente = await resolverCodigoColetor(nenhum, 'tenant-a', 1, 'NAO-EXISTE');
  assert.strictEqual(ausente.status, 404);
  assert.ok(ausente.body.error.includes('Nada foi gravado'));
  assert.ok(!ausente.body.codigoEstoque);
});

test('a fase 3 não grava estoque e não entra na fórmula oficial', () => {
  for (const arq of ['services/wms-coletor-codigo.service.js', 'services/wms-fefo-sugestao.service.js', 'controllers/wms-coletor.controller.js']) {
    const src = ler(arq);
    assert.ok(!/\bINSERT\b/i.test(src), arq);
    assert.ok(!/\bUPDATE\b/i.test(src), arq);
    assert.ok(!/\bDELETE\b/i.test(src), arq);
    assert.ok(!src.includes('WMS_MOVIMENTO_ESTOQUE'), arq);
    assert.ok(!src.includes('WMS_RESERVA_ESTOQUE_OPL'), arq);
    assert.ok(!src.includes('req.query.tenant'), arq);
    assert.ok(!src.includes('req.body.tenant'), arq);
  }
  const ctrl = ler('controllers/wms-coletor.controller.js');
  assert.ok(ctrl.includes('tenantIdForRequest'));

  const rec = ler('routes/wms-recebimento.routes.js');
  const sep = ler('routes/wms-separacao.routes.js');
  assert.ok(rec.indexOf('/wms/recebimento/coletor-codigo') > rec.indexOf('router.use(towerAuthAndTenant)'));
  assert.ok(sep.indexOf('/wms/separacao/opl/coletor-codigo') > sep.indexOf('router.use(towerAuthAndTenant)'));
  assert.ok(sep.indexOf('/wms/separacao/opl/sugestao-fefo') > sep.indexOf('router.use(towerAuthAndTenant)'));

  const cob = ler('services/wms-opl-cobertura-estoque.service.js');
  const oficial = entre(
    cob,
    'async function saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos(',
    'async function mapReservaOutrosEspelhosOplPorCdProduto('
  );
  assert.ok(oficial.includes('saldoPorCdProdutoRecebimentoEncerrado('));
  assert.ok(oficial.includes('somaMovimentosPorCdProduto('));
  assert.ok(!oficial.includes('FEFO'));
  assert.ok(!oficial.includes('CODIGO_BARRAS'));

  const telaRec = ler('public/modulos/estoque-recebimento/js/script.js');
  const fnRec = entre(telaRec, 'function lerColetorRecebimento(', 'function ligarColetorRecebimento(');
  assert.ok(fnRec.includes('/api/wms/recebimento/coletor-codigo'));
  assert.ok(!fnRec.includes('encerrarRecebimento'));
  assert.ok(!fnRec.includes('salvarConferencia'));
  assert.ok(!fnRec.includes('/conferencia'));
  const htmlRec = ler('public/modulos/estoque-recebimento/index.html');
  assert.ok(htmlRec.includes('id="wmsRecColetorCodigo"'));
  assert.ok(htmlRec.includes('id="btnSalvarConferencia"'));
  assert.ok(htmlRec.includes('id="btnEncerrarRecebimento"'));
  assert.ok(htmlRec.includes("html[data-theme='dark'] .wms-rec-container .wms-coletor-painel"));

  const telaSep = ler('public/modulos/estoque-separacao/js/script.js');
  const fnSep = entre(telaSep, 'function lerColetorPicking(', 'function ligarColetorPicking(');
  assert.ok(fnSep.includes('/api/wms/separacao/opl/coletor-codigo'));
  assert.ok(fnSep.includes('consultarSugestaoFefo'));
  assert.ok(!fnSep.includes('salvarPicking'));
  assert.ok(!fnSep.includes('/picking'));
  assert.ok(!fnSep.includes('.value'));
  const htmlSep = ler('public/modulos/estoque-separacao/index.html');
  assert.ok(htmlSep.includes('id="oplColetorCodigo"'));
  assert.ok(htmlSep.includes('id="oplFefoSugestao"'));
  assert.ok(htmlSep.includes('id="btnSalvarPicking"'));
  assert.ok(htmlSep.includes("html[data-theme='dark'] .wms-sep-container .wms-coletor-painel"));
  assert.ok(htmlSep.includes('html[data-theme=\'dark\'] .wms-sep-container .wms-fefo-tabela'));
  assert.ok(htmlRec.includes('id="wmsRecColetorConfirma"'));
  assert.ok(htmlSep.includes('id="oplColetorConfirma"'));
  const ligarRec = entre(telaRec, 'function ligarColetorRecebimento(', 'if (document.readyState');
  assert.ok(ligarRec.includes('ev.repeat'));
  assert.ok(!ligarRec.includes("ev.key !== 'Tab'"));
  const ligarSep = entre(telaSep, 'function ligarColetorPicking(', 'definirProgAmanha(');
  assert.ok(ligarSep.includes('ev.repeat'));
  assert.ok(!ligarSep.includes("ev.key !== 'Tab'"));
});

test('o menu do coletor libera só o admin e a tela segue o padrão dos módulos', () => {
  const sql = ler('scripts/menu_estoque_coletor_postgres.sql');
  assert.ok(sql.includes("'estoque-coletor'"));
  assert.ok(sql.includes("'6.4.Coletor'"));
  assert.ok(sql.includes("'admin'"));
  assert.ok(!/\bDROP\b/i.test(sql));
  assert.ok(!/\bDELETE\s+FROM\b/i.test(sql));
  const menu = ler('scripts/completar_menu_faltante_postgres.sql');
  assert.ok(menu.includes("'estoque-coletor'"));
  const html = ler('public/modulos/estoque-coletor/index.html');
  assert.ok(html.includes('id="tab-comousar"'));
  assert.ok(html.includes('Como usar'));
  assert.ok(html.includes('id="filtroForm"'));
  assert.ok(html.includes('onsubmit="return false;"'));
  assert.ok(html.includes('btn-filtro-limpar'));
  assert.ok(html.includes('btn-filtro-aplicar'));
  assert.ok(html.includes('btn-filtro-novo'));
  assert.ok(html.includes('calculando-overlay'));
  assert.ok(html.includes("html[data-theme='dark'] .col-container .filtros-box"));
  assert.ok(html.includes('id="colCodigo"'));
  assert.ok(html.includes('id="colOnde"'));
  const js = ler('public/modulos/estoque-coletor/js/script.js');
  assert.ok(js.includes('mostrarOnde'));
  assert.ok(js.includes('requestAnimationFrame'));
  assert.ok(js.includes('/api/wms/recebimento/coletor-codigo'));
  assert.ok(js.includes('/api/wms/separacao/opl/sugestao-fefo'));
  assert.ok(!js.includes("method: 'POST'"));
  assert.ok(!js.includes("method: 'PUT'"));
  assert.ok(!js.includes("method: 'DELETE'"));
  const dash = ler('public/js/dashboard.js');
  assert.ok(dash.includes("'estoque-coletor': 'barcode'"));
  const hub = ler('public/modulos/estoque/js/script.js');
  assert.ok(hub.includes("programa: 'estoque-coletor'"));
});
