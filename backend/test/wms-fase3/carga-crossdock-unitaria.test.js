'use strict';

/**
 * Fase 3 da carga de crossdock — sem banco operacional.
 * A saída continua na expedição que já existe. O embarcador é marca do cadastro.
 * Uma carreta não mistura Blocada por SKU com Separada por NF.
 */

process.env.DB_HOST = '127.0.0.1';
process.env.DB_SERVER = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_DATABASE = 'atlas_wms_fase3_carga_sem_conexao';
process.env.JWT_SECRET = 'wms-fase3-carga-teste-local';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

const backend = path.join(__dirname, '..', '..');

function ler(rel) {
  return fs.readFileSync(path.join(backend, rel), 'utf8');
}

test('baixar a saída não passa pelo encerramento de saldo', () => {
  const svc = ler('services/wms-crossdock-carga.service.js');
  const fn = svc.slice(svc.indexOf('async function baixarSaida('), svc.indexOf('async function etiquetaDaNf('));
  assert.ok(svc.includes("THEN 'CONFERIDA'"));
  assert.ok(svc.includes("'CROSSDOCK_SAIDA'"));
  assert.ok(fn.includes('lancarSaidaEstoque'));
  assert.ok(fn.includes("!== 'SAIDA'"));
  assert.ok(fn.includes("ST_CROSS\" = 'SAIU'"));
  assert.ok(fn.includes("STATUS_CARGA\" = 'EXPEDIDA'"));
  assert.ok(!fn.includes('persistirEncerramentoDocumento'));
  const tela = ler('public/modulos/estoque-crossdock/js/script.js');
  assert.ok(tela.includes('baixar-saida'));
  assert.ok(tela.includes("'Baixadas'"));
  assert.ok(tela.includes("'Encerradas'"));
  assert.ok(tela.includes("t: 'Notas'"));
  assert.ok(!tela.includes("t: 'Na van'"));
  assert.ok(!tela.includes("t: 'No veículo'"));
  const html = ler('public/modulos/estoque-crossdock/index.html');
  assert.ok(html.includes('.cdk-contadores-3'));
  assert.ok(html.includes('.cdk-container [hidden] { display: none !important; }'));
});

test('o tempo na carreta só fecha quando o fim está apontado', () => {
  const { minutosNaCarreta } = require('../../services/wms-crossdock-carga.service');
  const inicio = '2026-12-08T18:00:00.000Z';
  const fim = '2026-12-08T19:30:00.000Z';
  assert.strictEqual(minutosNaCarreta('2026-12-08T17:00:00.000Z', inicio, null), null);
  assert.strictEqual(minutosNaCarreta('2026-12-08T17:00:00.000Z', inicio, fim), 90);
  assert.strictEqual(minutosNaCarreta('2026-12-08T18:20:00.000Z', inicio, fim), 70);
  assert.strictEqual(minutosNaCarreta('2026-12-08T19:40:00.000Z', inicio, fim), 0);
  assert.strictEqual(minutosNaCarreta('2026-12-08T18:00:00.000Z', null, fim), 90);
});

test('uma carreta não troca de modo depois que já tem nota', () => {
  const { modoPodeTrocar, MODOS } = require('../../services/wms-crossdock-carga.service');
  assert.deepStrictEqual(MODOS, ['BLOCADO_SKU', 'POR_NF']);
  assert.strictEqual(modoPodeTrocar('POR_NF', 'POR_NF', 12).ok, true);
  assert.strictEqual(modoPodeTrocar('BLOCADO_SKU', 'BLOCADO_SKU', 500).ok, true);
  assert.strictEqual(modoPodeTrocar('POR_NF', 'BLOCADO_SKU', 0).ok, true);
  assert.strictEqual(modoPodeTrocar('BLOCADO_SKU', 'POR_NF', 0).ok, true);
  assert.strictEqual(modoPodeTrocar('POR_NF', 'BLOCADO_SKU', 1).ok, false);
  assert.strictEqual(modoPodeTrocar('BLOCADO_SKU', 'POR_NF', 3).ok, false);
  assert.strictEqual(modoPodeTrocar(null, 'OUTRO', 0).ok, false);
});

test('a entrada não importa sem embarcador e sem dono do estoque', () => {
  const { bloqueioImportacaoEntrada } = require('../../services/wms-crossdock-carga.service');
  assert.strictEqual(bloqueioImportacaoEntrada('ENTRADA', null, null), 'Informe o embarcador e o dono do estoque antes de importar as notas desta entrada.');
  assert.strictEqual(bloqueioImportacaoEntrada('ENTRADA', 10, null), 'Informe o embarcador antes de importar as notas desta entrada.');
  assert.strictEqual(bloqueioImportacaoEntrada('ENTRADA', null, 4), 'Informe o dono do estoque antes de importar as notas desta entrada.');
  assert.strictEqual(bloqueioImportacaoEntrada('ENTRADA', 10, 4), null);
  assert.strictEqual(bloqueioImportacaoEntrada('SAIDA', null, null), null);
  const ctrl = ler('controllers/wms-recebimento.controller.js');
  assert.ok(ctrl.includes('bloqueioImportacaoEntrada'));
  assert.ok(ctrl.includes('gravarEmbarcadorInformado'));
});

test('a importação da carreta grava o emitente como embarcador', () => {
  const ctrl = ler('controllers/wms-recebimento.controller.js');
  const svc = ler('services/wms-embarcador-xml.service.js');
  assert.ok(ctrl.includes('ligarEmbarcadorDaCarga'));
  assert.ok(ctrl.includes('garantirEmbarcadorDoEmitente'));
  assert.ok(ctrl.includes('atribuirEmbarcadorSeVazio'));
  assert.ok(svc.includes('FGEMBARCADOR'));
  assert.ok(svc.includes('"CD_EMBARCADOR" IS NULL'));
  assert.ok(!svc.includes('Cacau'));
});

test('a carga não cria expedição nem cadastro novo', () => {
  const src = ler('services/wms-crossdock-carga.service.js');
  assert.ok(!/INSERT\s+INTO\s+"WMS_EXPEDICAO_CARGA"/i.test(src));
  assert.ok(!/INSERT\s+INTO\s+"WMS_CARGA_PROGRAMADA"/i.test(src));
  assert.ok(!/INSERT\s+INTO\s+"CADASTROGERAL"/i.test(src));
  assert.ok(src.includes('FGEMBARCADOR'));
  assert.ok(src.includes('WMS_CARGA_PROGRAMADA_ROMANEIO'));
  assert.ok(src.includes('desfazerSaidaPorCargaProgramada'));
  assert.ok(!src.includes('Cacau'));
  assert.ok(!src.includes('Nutriville'));
});

test('confirmar saída marca SAIU e reabrir devolve, sem expedição nova', () => {
  const exp = ler('controllers/wms-expedicao.controller.js');
  const saida = exp.slice(exp.indexOf('async function confirmarSaida('), exp.indexOf('async function', exp.indexOf('async function confirmarSaida(') + 10));
  const reabrir = exp.slice(exp.indexOf('async function reabrirExpedicao('), exp.indexOf('async function', exp.indexOf('async function reabrirExpedicao(') + 10));
  assert.ok(saida.includes('marcarSaidaPorCargaProgramada'));
  assert.ok(!saida.includes('CREATE TABLE'));
  assert.ok(reabrir.includes('desfazerSaidaPorCargaProgramada'));
  assert.ok(!reabrir.includes('CREATE TABLE'));
});
