'use strict';

const svc = require('../services/wms-palete-movimentacao.service');
const { tenantIdForRequest } = require('../utils/tenant-context');
const { getSgUser } = require('../utils/audit');

function detalheErro(e) {
  if (!e) return '';
  const code = e.code ? '[' + e.code + '] ' : '';
  return code + String(e.message || e).split('\n')[0].slice(0, 240);
}

function responder(res, r) {
  if (r && r.err) return res.status(r.status || 400).json({ error: r.err });
  return res.json(r && Object.prototype.hasOwnProperty.call(r, 'ok') ? r.ok : r);
}

async function tratar(res, fn) {
  try {
    return await fn();
  } catch (e) {
    if (svc.schemaMissing(e)) {
      return res.status(503).json({
        error: 'A movimentação de palete ainda não está neste banco. Execute backend/scripts/adicionar_wms_unidade_logistica_postgres.sql e backend/scripts/adicionar_wms_palete_movimentacao_postgres.sql.',
      });
    }
    console.error('[WMS palete]:', e);
    return res.status(500).json({ error: 'Erro na movimentação do palete: ' + detalheErro(e) });
  }
}

async function buscar(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.buscar(tenantIdForRequest(req), req.params.codigo));
  });
}

async function listar(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.listar(tenantIdForRequest(req), {
      situacao: req.query.situacao,
      cdCarga: req.query.cdCarga,
    }));
  });
}

async function mover(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.mover(tenantIdForRequest(req), getSgUser(req), req.body || {}));
  });
}

async function conferir(req, res) {
  return tratar(res, async () => {
    const body = {
      codigo: req.query.codigo || (req.body && req.body.codigo),
      cdCarga: req.params.cdCarga,
    };
    responder(res, await svc.conferir(tenantIdForRequest(req), body));
  });
}

async function carregar(req, res) {
  return tratar(res, async () => {
    const body = Object.assign({}, req.body || {});
    if (req.params.cdCarga != null) body.cdCarga = req.params.cdCarga;
    responder(res, await svc.carregarNaCarga(tenantIdForRequest(req), getSgUser(req), body));
  });
}

async function reacondicionar(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.reacondicionar(tenantIdForRequest(req), getSgUser(req), req.body || {}));
  });
}

module.exports = {
  buscar,
  listar,
  mover,
  conferir,
  carregar,
  reacondicionar,
};
