'use strict';

const svc = require('../services/wms-endereco.service');
const { tenantIdForRequest } = require('../utils/tenant-context');
const { getSgUser } = require('../utils/audit');

function detalheErro(e) {
  if (!e) return '';
  const code = e.code ? '[' + e.code + '] ' : '';
  return code + String(e.message || e).split('\n')[0].slice(0, 240);
}

function schema(e) {
  return e && (e.code === '42P01' || e.code === '42703');
}

function responder(res, r) {
  if (r && r.err) return res.status(r.status || 400).json({ error: r.err });
  return res.json(r && Object.prototype.hasOwnProperty.call(r, 'ok') ? r.ok : r);
}

async function tratar(res, fn) {
  try {
    return await fn();
  } catch (e) {
    if (schema(e)) {
      return res.status(503).json({
        error: 'Endereçamento ainda não está neste banco. Execute backend/scripts/adicionar_wms_endereco_informativo_postgres.sql.',
      });
    }
    console.error('[WMS endereco]:', e);
    return res.status(500).json({ error: 'Erro no endereçamento: ' + detalheErro(e) });
  }
}

async function listarDepositos(req, res) {
  return tratar(res, async () => {
    const linhas = await svc.listarDepositos(tenantIdForRequest(req), {
      codigo: req.query.codigo,
      fgActive: req.query.fgActive,
      cdDono: req.query.cdDono,
    });
    res.json(linhas);
  });
}

async function criarDeposito(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.salvarDeposito(tenantIdForRequest(req), getSgUser(req), req.body || {}, null));
  });
}

async function atualizarDeposito(req, res) {
  return tratar(res, async () => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Depósito inválido.' });
    responder(res, await svc.salvarDeposito(tenantIdForRequest(req), getSgUser(req), req.body || {}, id));
  });
}

async function excluirDeposito(req, res) {
  return tratar(res, async () => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Depósito inválido.' });
    responder(res, await svc.excluirDeposito(tenantIdForRequest(req), id));
  });
}

async function listarEnderecos(req, res) {
  return tratar(res, async () => {
    const linhas = await svc.listarEnderecos(tenantIdForRequest(req), {
      cdDeposito: req.query.cdDeposito,
      codigo: req.query.codigo,
      fgActive: req.query.fgActive,
      cdProduto: req.query.cdProduto,
      cdDono: req.query.cdDono,
      setor: req.query.setor,
      rua: req.query.rua,
      modulo: req.query.modulo,
      nivel: req.query.nivel,
      produto: req.query.produto,
      lote: req.query.lote,
    });
    res.json(linhas);
  });
}

async function previsualizarGrade(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.previsualizarGrade(tenantIdForRequest(req), req.body || {}));
  });
}

async function gerarEmMassa(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.gerarEnderecosEmMassa(tenantIdForRequest(req), getSgUser(req), req.body || {}));
  });
}

async function criarEndereco(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.salvarEndereco(tenantIdForRequest(req), getSgUser(req), req.body || {}, null));
  });
}

async function atualizarEndereco(req, res) {
  return tratar(res, async () => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Endereço inválido.' });
    responder(res, await svc.salvarEndereco(tenantIdForRequest(req), getSgUser(req), req.body || {}, id));
  });
}

async function excluirEndereco(req, res) {
  return tratar(res, async () => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Endereço inválido.' });
    responder(res, await svc.excluirEndereco(tenantIdForRequest(req), id));
  });
}

async function cena3d(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.cenaDeposito(tenantIdForRequest(req), req.query.cdDeposito));
  });
}

async function locais(req, res) {
  return tratar(res, async () => {
    const linhas = await svc.listarLocaisEndereco(tenantIdForRequest(req), req.query.cdDeposito);
    res.json(linhas);
  });
}

async function mapa(req, res) {
  return tratar(res, async () => {
    const linhas = await svc.mapaEnderecos(tenantIdForRequest(req), req.query.cdDono);
    res.json(linhas);
  });
}

async function enderecosDoProduto(req, res) {
  return tratar(res, async () => {
    const id = parseInt(req.params.cdProduto, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Produto inválido.' });
    responder(res, await svc.listarEnderecosDoProduto(tenantIdForRequest(req), id));
  });
}

async function produtosDoEndereco(req, res) {
  return tratar(res, async () => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Endereço inválido.' });
    responder(res, await svc.listarProdutosDoEndereco(tenantIdForRequest(req), id, req.query.cdDono));
  });
}

async function associar(req, res) {
  return tratar(res, async () => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Endereço inválido.' });
    responder(res, await svc.associarProduto(tenantIdForRequest(req), getSgUser(req), id, req.body || {}));
  });
}

async function desassociar(req, res) {
  return tratar(res, async () => {
    const id = parseInt(req.params.id, 10);
    const cdProduto = parseInt(req.params.cdProduto, 10);
    if (!Number.isFinite(id) || !Number.isFinite(cdProduto)) {
      return res.status(400).json({ error: 'Associação inválida.' });
    }
    responder(res, await svc.desassociarProduto(tenantIdForRequest(req), id, cdProduto));
  });
}

module.exports = {
  listarDepositos,
  criarDeposito,
  atualizarDeposito,
  excluirDeposito,
  listarEnderecos,
  locais,
  previsualizarGrade,
  gerarEmMassa,
  criarEndereco,
  atualizarEndereco,
  excluirEndereco,
  cena3d,
  mapa,
  enderecosDoProduto,
  produtosDoEndereco,
  associar,
  desassociar,
};
