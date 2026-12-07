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
