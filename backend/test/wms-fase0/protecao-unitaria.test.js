'use strict';

/**
 * Fase 0 — testes que não abrem conexão com o banco operacional.
 * O pool é apontado para uma porta fechada antes de carregar os módulos.
 * Se algum teste consultar o Postgres, a consulta falha aqui e não em atlas_cargo_prd.
 */

process.env.DB_HOST = '127.0.0.1';
process.env.DB_SERVER = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_DATABASE = 'atlas_wms_fase0_sem_conexao';
process.env.JWT_SECRET = 'wms-fase0-teste-local';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const express = require('express');

const backend = path.join(__dirname, '..', '..');

function ler(rel) {
  return fs.readFileSync(path.join(backend, rel), 'utf8');
}

test('fórmula oficial do saldo permanece a conferência encerrada mais o ledger', () => {
  const src = ler('services/wms-opl-cobertura-estoque.service.js');
  const fn = src.slice(
    src.indexOf('async function saldoPorCdProdutoRecebimentoEncerrado('),
    src.indexOf('async function saldoPorCdProdutoRecebimentoNaoEncerrado(')
  );
  assert.ok(fn.includes('"CONFERENCIA_JSON"'));
  assert.ok(fn.includes("= 'ENCERRADA'"));
  assert.ok(fn.includes("elem->>'qtdConvertida'"));
  assert.ok(!fn.includes('ENTRADA_NF'));

  const mov = src.slice(
    src.indexOf('async function somaMovimentosPorCdProduto('),
    src.indexOf('async function saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos(')
  );
  assert.ok(mov.includes('"WMS_MOVIMENTO_ESTOQUE"'));
  assert.ok(mov.includes('SUM("QTD")'));

  const oficial = src.slice(
    src.indexOf('async function saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos('),
    src.indexOf('async function mapReservaOutrosEspelhosOplPorCdProduto(')
  );
  assert.ok(oficial.includes('saldoPorCdProdutoRecebimentoEncerrado('));
  assert.ok(oficial.includes('somaMovimentosPorCdProduto('));
  assert.ok(!oficial.includes('DELETE'));
});

test('reabertura continua existindo e não apaga movimento', () => {
  const src = ler('controllers/wms-recebimento.controller.js');
  const ini = src.indexOf('async function reabrirRecebimento(');
  const fim = src.indexOf('async function criarLoteCrossdock(');
  const fn = src.slice(ini, fim);
  assert.ok(ini > 0 && fim > ini);
  assert.ok(fn.includes("SET \"ST_RECEBIMENTO\" = 'REABERTA'"));
  assert.ok(fn.includes('"SG_USER_REABERTURA"'));
  assert.ok(fn.includes('"DS_MOTIVO_REABERTURA"'));
  assert.ok(!/DELETE\s+FROM\s+"WMS_MOVIMENTO_ESTOQUE"/i.test(fn));
  const persist = src.slice(
    src.indexOf('async function persistirEncerramentoDocumento('),
    src.indexOf('async function encerrarRecebimento(')
  );
  const enc = src.slice(src.indexOf('async function encerrarRecebimento('), ini);
  assert.ok(persist.includes("<> 'ENCERRADA'"));
  assert.ok(enc.includes('persistirEncerramentoDocumento('));
  assert.ok(!enc.includes('WMS_CROSSDOCK'));
});

test('teto da baixa: saldo zero ou negativo não libera quantidade; saldo positivo mantém o mínimo', () => {
  const { limitarQtdBaixaPorSaldo } = require('../../services/wms-baixa-estoque.service');
  assert.strictEqual(limitarQtdBaixaPorSaldo(5, 0, 0, false), 0);
  assert.strictEqual(limitarQtdBaixaPorSaldo(5, -3, 9, false), 0);
  assert.strictEqual(limitarQtdBaixaPorSaldo(5, Number.NaN, 0, false), 0);
  assert.strictEqual(limitarQtdBaixaPorSaldo(10, 4, 0, false), 4);
  assert.strictEqual(limitarQtdBaixaPorSaldo(3, 10, 0, false), 3);
  assert.strictEqual(limitarQtdBaixaPorSaldo(10, 8, 2, true), 2);
  assert.strictEqual(limitarQtdBaixaPorSaldo(10, 5, 0, true), 5);
  assert.strictEqual(limitarQtdBaixaPorSaldo(10, 0, 4, true), 0);
  assert.strictEqual(limitarQtdBaixaPorSaldo(10, -1, 4, true), 0);
});

test('composição da fórmula em executor falso: encerrada + movimento, sem somar duas vezes', async () => {
  const { saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos } = require('../../services/wms-opl-cobertura-estoque.service');
  const db = {
    async query(sql) {
      const s = String(sql);
      if (s.includes('CONFERENCIA_JSON')) {
        assert.ok(s.includes("= 'ENCERRADA'"));
        return { rows: [{ cd_produto: 7, saldo: '10' }, { cd_produto: 8, saldo: '2' }] };
      }
      if (s.includes('WMS_MOVIMENTO_ESTOQUE')) {
        return { rows: [{ CD_PRODUTO: 7, q: '-4' }] };
      }
      throw new Error('SQL inesperada na fórmula');
    },
  };
  const map = await saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos('tenant-teste', 1, db);
  assert.strictEqual(map.get(7), 6);
  assert.strictEqual(map.get(8), 2);
  assert.strictEqual(map.has(9), false);
});

test('os treze routers WMS exigem towerAuthAndTenant antes das rotas', () => {
  const arquivos = [
    'routes/wms-cadastro.routes.js',
    'routes/wms-recebimento.routes.js',
    'routes/wms-separacao.routes.js',
    'routes/wms-carga.routes.js',
    'routes/wms-expedicao.routes.js',
    'routes/wms-relatorios.routes.js',
    'routes/wms-inventario.routes.js',
    'routes/wms-dashboard.routes.js',
    'routes/wms-baixa-estoque.routes.js',
    'routes/wms-transferencia-dono.routes.js',
    'routes/wms-reservas-opl.routes.js',
    'routes/wms-diagnostico-sku.routes.js',
    'routes/wms-auditoria-saude.routes.js',
  ];
  for (const rel of arquivos) {
    const src = ler(rel);
    const uso = src.indexOf('router.use(towerAuthAndTenant)');
    const primeiraRota = src.search(/router\.(get|post|put|patch|delete)\(/);
    assert.ok(uso > 0, rel + ' sem router.use(towerAuthAndTenant)');
    assert.ok(primeiraRota > uso, rel + ' registra rota antes do middleware');
  }
});

test('pedido sem Bearer ou com token inválido recebe 401 e não segue o handler', async () => {
  const app = express();
  app.use(express.json());
  app.use(require('../../routes/wms-transferencia-dono.routes'));
  app.use(require('../../routes/wms-reservas-opl.routes'));
  app.use(require('../../routes/wms-diagnostico-sku.routes'));
  app.use(require('../../routes/wms-auditoria-saude.routes'));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const port = server.address().port;
    async function pedir(method, urlPath, headers) {
      const res = await fetch('http://127.0.0.1:' + port + urlPath, { method, headers });
      const text = await res.text();
      return { status: res.status, text };
    }
    const casos = [
      ['GET', '/wms/auditoria-saude'],
      ['GET', '/wms/auditoria-saude.html'],
      ['GET', '/wms/transferencias'],
      ['GET', '/wms/diagnostico-sku?cdDono=1&codigo=x'],
      ['POST', '/wms/transferencias'],
      ['POST', '/wms/reservas-opl/limpar-orfas'],
      ['GET', '/wms/reservas-opl/orfas'],
    ];
    for (const [method, urlPath] of casos) {
      const sem = await pedir(method, urlPath, { 'user-login': 'alguem' });
      assert.strictEqual(sem.status, 401, method + ' ' + urlPath + ' sem Bearer: ' + sem.status + ' ' + sem.text);
      const ruim = await pedir(method, urlPath, { Authorization: 'Bearer token-invalido', 'user-login': 'alguem' });
      assert.strictEqual(ruim.status, 401, method + ' ' + urlPath + ' token inválido: ' + ruim.status);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('tenant da requisição vem do usuário autenticado, não de query ou header', () => {
  const { attachTenantContext } = require('../../middleware/tenant.middleware');
  const { tenantIdForRequest } = require('../../utils/tenant-context');
  const req = {
    user: { login: 'op', tenantId: 'tenant-a' },
    query: { tenantId: 'tenant-b', tenant: 'tenant-b' },
    headers: { 'x-tenant-id': 'tenant-b' },
  };
  attachTenantContext(req, {}, () => {});
  assert.strictEqual(req.tenantId, 'tenant-a');
  assert.strictEqual(tenantIdForRequest(req), 'tenant-a');
});
