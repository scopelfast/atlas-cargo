'use strict';

const svc = require('../services/wms-acondicionamento.service');
const etq = require('../services/wms-etiqueta-palete.service');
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
    if (etq.schemaMissing(e)) {
      return res.status(503).json({
        error:
          'A etiqueta de palete ainda não está neste banco. Execute backend/scripts/adicionar_wms_unidade_logistica_postgres.sql.',
      });
    }
    if (svc.schemaMissing(e)) {
      return res.status(503).json({
        error:
          'Ocupação de endereço ainda não está neste banco. Execute backend/scripts/adicionar_wms_ocupacao_endereco_postgres.sql.',
      });
    }
    console.error('[WMS acondicionamento]:', e);
    return res.status(500).json({ error: 'Erro no acondicionamento: ' + detalheErro(e) });
  }
}

async function pendentes(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.listarPendentes(tenantIdForRequest(req), {
      cdDono: req.query.cdDono,
      cdNfe: req.query.cdNfe,
    }));
  });
}

async function endereco(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.resolverEndereco(tenantIdForRequest(req), req.query.codigo || req.query.q));
  });
}

function filtroEtiqueta(req, body) {
  const b = body || {};
  return {
    cdDono: b.cdDono != null ? b.cdDono : req.query.cdDono,
    serie: b.serie != null ? b.serie : req.query.serie,
    cdNfe: b.cdNfe != null ? b.cdNfe : req.query.cdNfe,
  };
}

async function listarEtiquetas(req, res) {
  return tratar(res, async () => {
    responder(res, await etq.listar(
      tenantIdForRequest(req),
      req.query.nf || req.query.q,
      filtroEtiqueta(req)
    ));
  });
}

async function gerarEtiquetas(req, res) {
  return tratar(res, async () => {
    const body = req.body || {};
    responder(res, await etq.gerar(
      tenantIdForRequest(req),
      getSgUser(req),
      body.nf || body.q || req.query.nf,
      filtroEtiqueta(req, body)
    ));
  });
}

module.exports = {
  pendentes,
  endereco,
  listarEtiquetas,
  gerarEtiquetas,
};
