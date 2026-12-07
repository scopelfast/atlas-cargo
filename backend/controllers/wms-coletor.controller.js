'use strict';

const { pool } = require('../config/db');
const { tenantIdForRequest } = require('../utils/tenant-context');
const { resolverCodigoColetor, ondeEstaProduto } = require('../services/wms-coletor-codigo.service');
const { sugerirFefoSku } = require('../services/wms-fefo-sugestao.service');

async function resolverCodigoColetorHttp(req, res) {
  try {
    const tid = tenantIdForRequest(req);
    const cdDono = parseInt(req.query.cdDono, 10);
    const codigo = req.query.codigo;
    const out = await resolverCodigoColetor(pool, tid, cdDono, codigo);
    if (out.status === 200 && out.body && Number.isFinite(parseInt(out.body.cdProduto, 10))) {
      try {
        out.body.onde = await ondeEstaProduto(pool, tid, cdDono, parseInt(out.body.cdProduto, 10));
      } catch (errOnde) {
        console.error('[WMS coletor] onde:', errOnde);
        out.body.onde = { posicoes: [], qtdEnderecada: null, enderecoIndisponivel: true };
      }
    }
    return res.status(out.status).json(out.body);
  } catch (e) {
    console.error('[WMS coletor] resolverCodigo:', e);
    return res.status(500).json({ error: 'Erro ao ler o código. Nada foi gravado.' });
  }
}

async function sugestaoFefoHttp(req, res) {
  try {
    const tid = tenantIdForRequest(req);
    const cdDono = parseInt(req.query.cdDono, 10);
    const cdProduto = parseInt(req.query.cdProduto, 10);
    if (!Number.isFinite(cdDono) || !Number.isFinite(cdProduto)) {
      return res.status(400).json({ error: 'Informe cdDono e cdProduto.' });
    }
    const out = await sugerirFefoSku(tid, cdDono, cdProduto);
    return res.json(out);
  } catch (e) {
    console.error('[WMS coletor] sugestaoFefo:', e);
    return res.status(500).json({
      confiavel: false,
      validade: null,
      validadeBr: null,
      lotes: [],
      mensagem: 'Não há sugestão FEFO confiável. A consulta falhou.',
      aviso: null,
    });
  }
}

module.exports = {
  resolverCodigoColetorHttp,
  sugestaoFefoHttp,
};
