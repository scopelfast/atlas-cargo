'use strict';

const assert = require('assert');
const test = require('node:test');
const { classificarSituacaoNota, normalizarSituacao } = require('../../services/wms-relatorio-notas-cross.service');

test('pendente de entrega é a nota encerrada que nenhuma saída baixou', () => {
  assert.strictEqual(classificarSituacaoNota('ENCERRADA', null), 'PENDENTE');
  assert.strictEqual(classificarSituacaoNota('ENCERRADA', 'CDK-1'), 'SAIU');
  assert.strictEqual(classificarSituacaoNota('ABERTA', null), 'SEM_ENCERRAR');
  assert.strictEqual(normalizarSituacao(''), 'PENDENTE');
  assert.strictEqual(normalizarSituacao('todas'), '');
});
