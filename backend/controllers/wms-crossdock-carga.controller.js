'use strict';

const { getSgUser } = require('../utils/audit');
const { tenantIdForRequest } = require('../utils/tenant-context');
const { ErroCrossdock } = require('../services/wms-crossdock.service');
const carga = require('../services/wms-crossdock-carga.service');

function responder(res, err, ok) {
  if (err) {
    const status = err instanceof ErroCrossdock ? err.status : 500;
    if (status >= 500) console.error('[WMS carga cross]', err.message || err);
    if (carga.schemaMissing(err)) {
      const faltaDescarga = /DESCARGA|TP_ACOND|LOTE_EQUIPE/i.test(String(err.message || ''));
      const script = faltaDescarga
        ? 'adicionar_wms_crossdock_descarga_postgres.sql'
        : 'adicionar_wms_crossdock_carga_fase3_postgres.sql';
      return res.status(503).json({
        error: 'Estrutura da carga de crossdock ausente. Execute backend/scripts/' + script + '.',
      });
    }
    return res.status(status).json({ error: err.message || 'Erro na carga de crossdock.' });
  }
  return res.json(ok);
}

function id(req, nome) {
  return parseInt(req.params[nome], 10);
}

module.exports = {
  obter: async (req, res) => {
    try {
      const cd = id(req, 'cdLote');
      if (!Number.isFinite(cd)) return res.status(400).json({ error: 'Código inválido.' });
      res.json({ carga: await carga.obter(tenantIdForRequest(req), cd) });
    } catch (e) { responder(res, e); }
  },
  salvar: async (req, res) => {
    try {
      const cd = id(req, 'cdLote');
      if (!Number.isFinite(cd)) return res.status(400).json({ error: 'Código inválido.' });
      const row = await carga.salvarDados(tenantIdForRequest(req), getSgUser(req), cd, req.body);
      res.json({ carga: row });
    } catch (e) { responder(res, e); }
  },
  painel: async (req, res) => {
    try {
      const cd = id(req, 'cdLote');
      res.json(await carga.painel(tenantIdForRequest(req), cd));
    } catch (e) { responder(res, e); }
  },
  notas: async (req, res) => {
    try {
      res.json(await carga.listarNotas(tenantIdForRequest(req), id(req, 'cdLote'), req.query));
    } catch (e) { responder(res, e); }
  },
  marcarTodas: async (req, res) => {
    try {
      res.json(await carga.marcarTodasFisicas(tenantIdForRequest(req), id(req, 'cdLote')));
    } catch (e) { responder(res, e); }
  },
  fisica: async (req, res) => {
    try {
      const row = await carga.marcarFisica(
        tenantIdForRequest(req),
        id(req, 'cdLote'),
        id(req, 'cdNfe'),
        req.body && req.body.fisica !== false
      );
      res.json(row);
    } catch (e) { responder(res, e); }
  },
  skus: async (req, res) => {
    try {
      res.json(await carga.listagemSku(tenantIdForRequest(req), id(req, 'cdLote')));
    } catch (e) { responder(res, e); }
  },
  gravarSku: async (req, res) => {
    try {
      res.json(await carga.gravarConferenciaSku(tenantIdForRequest(req), id(req, 'cdLote'), (req.body && req.body.linhas) || []));
    } catch (e) { responder(res, e); }
  },
  liberar: async (req, res) => {
    try {
      res.json(await carga.liberarSeparacao(tenantIdForRequest(req), id(req, 'cdLote')));
    } catch (e) { responder(res, e); }
  },
  gerarRomaneios: async (req, res) => {
    try {
      res.json(await carga.gerarRomaneios(tenantIdForRequest(req), getSgUser(req), id(req, 'cdLote')));
    } catch (e) { responder(res, e); }
  },
  romaneioManual: async (req, res) => {
    try {
      res.status(201).json(await carga.criarRomaneioManual(tenantIdForRequest(req), getSgUser(req), id(req, 'cdLote'), req.body));
    } catch (e) { responder(res, e); }
  },
  listarRomaneios: async (req, res) => {
    try {
      res.json({ romaneios: await carga.listarRomaneios(tenantIdForRequest(req), id(req, 'cdLote')) });
    } catch (e) { responder(res, e); }
  },
  detalheRomaneio: async (req, res) => {
    try {
      res.json(await carga.detalheRomaneio(tenantIdForRequest(req), id(req, 'cdRomaneio')));
    } catch (e) { responder(res, e); }
  },
  ligarNotas: async (req, res) => {
    try {
      res.json(await carga.vincularNotasRomaneio(tenantIdForRequest(req), id(req, 'cdRomaneio'), (req.body && req.body.cdNfes) || []));
    } catch (e) { responder(res, e); }
  },
  separar: async (req, res) => {
    try {
      res.json(await carga.separar(tenantIdForRequest(req), id(req, 'cdRomaneio'), req.body));
    } catch (e) { responder(res, e); }
  },
  operadores: async (req, res) => {
    try {
      res.json({ operadores: await carga.listarOperadores(tenantIdForRequest(req)) });
    } catch (e) { responder(res, e); }
  },
  incluirEquipe: async (req, res) => {
    try {
      const cd = id(req, 'cdLote');
      if (!Number.isFinite(cd)) return res.status(400).json({ error: 'Código inválido.' });
      res.status(201).json(await carga.incluirEquipe(tenantIdForRequest(req), cd, req.body && req.body.cdCadastro));
    } catch (e) { responder(res, e); }
  },
  retirarEquipe: async (req, res) => {
    try {
      const cd = id(req, 'cdLote');
      const pessoa = Number(req.params.cdCadastro);
      if (!Number.isFinite(cd) || !Number.isFinite(pessoa)) return res.status(400).json({ error: 'Código inválido.' });
      res.json(await carga.retirarEquipe(tenantIdForRequest(req), cd, pessoa));
    } catch (e) { responder(res, e); }
  },
  embarcadores: async (req, res) => {
    try {
      res.json({ embarcadores: await carga.buscarEmbarcadores(tenantIdForRequest(req), req.query.q) });
    } catch (e) { responder(res, e); }
  },
  marcarEmbarcador: async (req, res) => {
    try {
      const cd = Number(req.body && req.body.cdCadastro);
      if (!Number.isFinite(cd)) return res.status(400).json({ error: 'Cadastro inválido.' });
      res.json(await carga.marcarEmbarcador(tenantIdForRequest(req), cd, req.body && req.body.marcar !== false));
    } catch (e) { responder(res, e); }
  },
  ligarSaida: async (req, res) => {
    try {
      res.json(await carga.vincularRomaneiosSaida(tenantIdForRequest(req), id(req, 'cdCarga'), (req.body && req.body.cdRomaneios) || []));
    } catch (e) { responder(res, e); }
  },
  romaneiosSaida: async (req, res) => {
    try {
      res.json({ romaneios: await carga.listarRomaneiosSaida(tenantIdForRequest(req), id(req, 'cdCarga')) });
    } catch (e) { responder(res, e); }
  },
  baixarSaida: async (req, res) => {
    try {
      const cd = id(req, 'cdLote');
      if (!Number.isFinite(cd)) return res.status(400).json({ error: 'Código inválido.' });
      res.json(await carga.baixarSaida(tenantIdForRequest(req), getSgUser(req), cd));
    } catch (e) { responder(res, e); }
  },
  entradaRetorno: async (req, res) => {
    try {
      const cd = id(req, 'cdLote');
      if (!Number.isFinite(cd)) return res.status(400).json({ error: 'Código inválido.' });
      const lista = (req.body && (req.body.refs || req.body.cdNfes)) || [];
      res.json(await carga.darEntradaRetorno(tenantIdForRequest(req), getSgUser(req), cd, lista));
    } catch (e) { responder(res, e); }
  },
  etiquetaNf: async (req, res) => {
    try {
      const row = await carga.etiquetaDaNf(tenantIdForRequest(req), id(req, 'cdNfe'));
      if (!row) return res.json({ crossdock: false });
      res.json({ crossdock: true, etiqueta: row });
    } catch (e) { responder(res, e); }
  },
};
