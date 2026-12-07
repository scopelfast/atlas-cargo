'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_DATABASE = 'atlas_wms_fase4_unit';
process.env.DB_SERVER = '';

const { recusarCampoDeSaldo, rotuloEndereco, siglaDoDeposito, montarGradeEnderecos, resumoGrade } = require('../../services/wms-endereco.service');

const raiz = path.join(__dirname, '..', '..');

function ler(rel) {
  return fs.readFileSync(path.join(raiz, rel), 'utf8');
}

test('endereço informativo recusa quantidade e lote', () => {
  assert.strictEqual(recusarCampoDeSaldo({ CODIGO: 'A1' }), null);
  assert.ok(recusarCampoDeSaldo({ qtd: '1' }));
  assert.ok(recusarCampoDeSaldo({ LOTE: 'L1' }));
  assert.strictEqual(recusarCampoDeSaldo({ qtd: '  ' }), null);
});

test('rótulo junta depósito, código e marca inativo', () => {
  assert.strictEqual(
    rotuloEndereco({
      DEPOSITO_CODIGO: 'GALPAO',
      CODIGO: 'A-01',
      SETOR: 'Seco',
      RUA: '1',
      MODULO: '',
      NIVEL: '2',
      POSICAO: '',
      FGACTIVE: 'S',
      DEPOSITO_ATIVO: 'S',
    }),
    'GALPAO / A-01 (Seco / 1 / 2)'
  );
  assert.ok(rotuloEndereco({ CODIGO: 'B-02', FGACTIVE: 'N', DEPOSITO_ATIVO: 'S' }).endsWith('(inativo)'));
});

test('o serviço de endereço não lê saldo, ledger nem conferência', () => {
  const src = ler('services/wms-endereco.service.js');
  assert.strictEqual(src.includes('WMS_MOVIMENTO_ESTOQUE'), false);
  assert.strictEqual(src.includes('CONFERENCIA_JSON'), false);
  assert.strictEqual(src.includes('saldoPorCdProduto'), false);
  assert.strictEqual(src.includes('WMS_RESERVA_ESTOQUE_OPL'), false);
});

test('a consulta de saldo da posição não junta endereço', () => {
  const src = ler('services/wms-relatorio-posicao-estoque.service.js');
  const ini = src.indexOf('const sql = `');
  const fim = src.indexOf('`;', ini);
  const sql = src.slice(ini, fim);
  assert.strictEqual(sql.includes('WMS_ENDERECO'), false);
  assert.strictEqual(sql.includes('WMS_DEPOSITO'), false);
  assert.strictEqual(sql.includes('AND qtd > 0'), false);
});

test('a fórmula oficial de saldo não foi alterada para endereço', () => {
  const src = ler('services/wms-opl-cobertura-estoque.service.js');
  const ini = src.indexOf('async function saldoPorCdProdutoRecebimentoEncerrado(');
  const fim = src.indexOf('async function saldoPorCdProdutoRecebimentoNaoEncerrado(', ini);
  const corpo = src.slice(ini, fim);
  assert.strictEqual(corpo.includes('qtd > 0'), false);
  assert.strictEqual(corpo.includes('ENDERECO'), false);
  assert.ok(corpo.includes("elem->>'qtdConvertida'"));
});

test('o script de endereço é aditivo e o controller usa o tenant da sessão', () => {
  const sql = ler('scripts/adicionar_wms_endereco_informativo_postgres.sql');
  assert.strictEqual(/\bDROP\b/i.test(sql), false);
  assert.strictEqual(sql.includes('WMS_MOVIMENTO_ESTOQUE'), false);
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS "WMS_DEPOSITO"'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS "WMS_ENDERECO"'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS "WMS_PRODUTO_ENDERECO"'));
  const ctrl = ler('controllers/wms-endereco.controller.js');
  assert.ok(ctrl.includes('tenantIdForRequest(req)'));
  assert.ok(ctrl.includes('cdDono: req.query.cdDono'));
  const svcSrc = ler('services/wms-endereco.service.js');
  const depIni = svcSrc.indexOf('async function listarDepositos');
  const depFim = svcSrc.indexOf('async function salvarDeposito', depIni);
  const dep = svcSrc.slice(depIni, depFim);
  assert.ok(dep.includes('p."CD_DONO"'));
  assert.strictEqual(ctrl.includes('req.body.TENANT_ID'), false);
  assert.strictEqual(ctrl.includes('req.query.tenant'), false);
  const routes = ler('routes/wms-endereco.routes.js');
  assert.ok(routes.indexOf('router.use(towerAuthAndTenant)') < routes.indexOf("router.get('/wms/enderecos'"));
  assert.ok(routes.includes("router.delete('/wms/depositos/:id'"));
  assert.ok(svcSrc.includes('Depósito possui endereço'));
  assert.ok(routes.includes("router.post('/wms/enderecos/gerar-massa'"));
  assert.ok(svcSrc.includes("await client.query('BEGIN')"));
  assert.ok(svcSrc.includes("await client.query('ROLLBACK')"));
});

test('a grade em massa numera ímpar à direita e par à esquerda', () => {
  assert.strictEqual(siglaDoDeposito('ATIV-DEP'), 'ATIV');
  const linhas = montarGradeEnderecos({ sigla: 'ATIV', setor: 'A', ruas: 5, predios: 20, niveis: 5, posicoes: 1 });
  assert.strictEqual(linhas.length, 500);
  function achar(rua, modulo, nivel) {
    return linhas.find(function (l) { return l.RUA === rua && l.MODULO === modulo && l.NIVEL === nivel; });
  }
  assert.deepStrictEqual(
    { c: achar('01', '01', '1').CODIGO, l: achar('01', '01', '1').LADO },
    { c: 'ATIV-A01-M01-N1-P01', l: 'Direito' }
  );
  assert.deepStrictEqual(
    { c: achar('01', '02', '1').CODIGO, l: achar('01', '02', '1').LADO },
    { c: 'ATIV-A01-M02-N1-P01', l: 'Esquerdo' }
  );
  assert.deepStrictEqual(
    { c: achar('01', '03', '2').CODIGO, l: achar('01', '03', '2').LADO },
    { c: 'ATIV-A01-M03-N2-P01', l: 'Direito' }
  );
  assert.deepStrictEqual(
    { c: achar('05', '20', '5').CODIGO, l: achar('05', '20', '5').LADO },
    { c: 'ATIV-A05-M20-N5-P01', l: 'Esquerdo' }
  );
  const p01 = achar('01', '01', '1');
  const p02 = achar('01', '02', '1');
  const p03 = achar('01', '03', '2');
  const p04 = achar('01', '04', '1');
  const p20 = achar('05', '20', '5');
  assert.strictEqual(p01.COORD_X, 0);
  assert.strictEqual(p01.COORD_Y, 0);
  assert.strictEqual(p01.COORD_Z, 1.9);
  assert.strictEqual(p01.ROTACAO_Y, 0);
  assert.strictEqual(p01.FG_CAMINHAVEL, 'N');
  assert.strictEqual(p01.FG_COLISAO, 'S');
  assert.strictEqual(p01.COR_SITUACAO, 'verde');
  assert.strictEqual(p01.LARGURA_M, 1.2);
  assert.strictEqual(p02.COORD_X, 0);
  assert.strictEqual(p02.COORD_Z, -1.9);
  assert.strictEqual(p02.ROTACAO_Y, 180);
  assert.strictEqual(p03.COORD_X, 1.35);
  assert.strictEqual(p03.COORD_Y, 1.5);
  assert.strictEqual(p03.COORD_Z, 1.9);
  assert.strictEqual(p04.COORD_X, 1.35);
  assert.strictEqual(p04.COORD_Z, -1.9);
  assert.strictEqual(achar('01', '05', '1').COORD_X, 2.7);
  assert.strictEqual(p01.LARGURA_CORREDOR_M, 2.8);
  assert.strictEqual(p01.DISTANCIA_PREDIOS_M, 0.15);
  assert.strictEqual(p20.COORD_X, 12.15);
  assert.strictEqual(p20.COORD_Y, 6);
  linhas.forEach(function (l) {
    const n = parseInt(l.MODULO, 10);
    assert.strictEqual(l.LADO, n % 2 === 1 ? 'Direito' : 'Esquerdo');
    assert.strictEqual(l.POSICAO, '01');
    assert.strictEqual(l.RUA.length, 2);
    assert.strictEqual(l.MODULO.length, 2);
  });
  const porRua = {};
  linhas.forEach(function (l) { porRua[l.RUA] = (porRua[l.RUA] || 0) + 1; });
  assert.deepStrictEqual(porRua, { '01': 100, '02': 100, '03': 100, '04': 100, '05': 100 });
  const segunda = resumoGrade(linhas, new Set(linhas.map(function (l) { return l.CODIGO.toLowerCase(); })));
  assert.strictEqual(segunda.aCriar, 0);
  assert.strictEqual(segunda.jaExistentes, 500);
  assert.strictEqual(segunda.pulados, 500);
  assert.strictEqual(segunda.amostra.length, 50);
});
