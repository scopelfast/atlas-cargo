'use strict';

const svc = require('../services/wms-ocupacao-endereco.service');
const acond = require('../services/wms-acondicionamento.service');
const { tenantIdForRequest } = require('../utils/tenant-context');
const { getSgUser } = require('../utils/audit');

function detalheErro(e) {
  if (!e) return '';
  const code = e.code ? '[' + e.code + '] ' : '';
  return code + String(e.message || e).split('\n')[0].slice(0, 240);
}

function responder(res, r) {
  if (r && r.err) {
    const body = { error: r.err };
    if (r.precisaAutorizacao) body.precisaAutorizacao = true;
    return res.status(r.status || 400).json(body);
  }
  return res.json(r && Object.prototype.hasOwnProperty.call(r, 'ok') ? r.ok : r);
}

async function tratar(res, fn) {
  try {
    return await fn();
  } catch (e) {
    if (svc.schemaMissing(e) || acond.schemaMissing(e)) {
      return res.status(503).json({
        error: 'Ocupação de endereço ainda não está neste banco. Execute backend/scripts/adicionar_wms_ocupacao_endereco_postgres.sql.',
      });
    }
    console.error('[WMS ocupacao endereco]:', e);
    return res.status(500).json({ error: 'Erro na ocupação de endereço: ' + detalheErro(e) });
  }
}

async function alocar(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.alocar(tenantIdForRequest(req), getSgUser(req), req.body || {}));
  });
}

async function retirar(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.retirar(tenantIdForRequest(req), getSgUser(req), req.body || {}));
  });
}

async function listar(req, res) {
  return tratar(res, async () => {
    responder(res, await svc.consultarOcupacao(tenantIdForRequest(req), {
      cdDono: req.query.cdDono,
      cdProduto: req.query.cdProduto,
      cdEndereco: req.query.cdEndereco,
    }));
  });
}

async function sugestao(req, res) {
  return tratar(res, async () => {
    responder(res, await acond.sugerirPosicao(tenantIdForRequest(req), {
      cdDono: req.query.cdDono,
      cdProduto: req.query.cdProduto,
      qtd: req.query.qtd,
      lote: req.query.lote,
      setor: req.query.setor,
      rua: req.query.rua,
      modulo: req.query.modulo,
      nivel: req.query.nivel,
      posicao: req.query.posicao,
      tipo: req.query.tipo,
      ocupacao: req.query.ocupacao,
      donoOcupacao: req.query.donoOcupacao,
    }));
  });
}

async function porEndereco(req, res) {
  return tratar(res, async () => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Endereço inválido.' });
    responder(res, await svc.consultarOcupacaoEndereco(tenantIdForRequest(req), id, {
      cdDono: req.query.cdDono,
      cdProduto: req.query.cdProduto,
    }));
  });
}

module.exports = {
  alocar,
  retirar,
  listar,
  sugestao,
  porEndereco,
};
