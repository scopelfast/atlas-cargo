'use strict';

const express = require('express');
const router = express.Router();
const { towerAuthAndTenant } = require('../middleware/tower-auth-chain.middleware');
const novidades = require('../services/sistema-novidades.service');

function toDto(r) {
  return {
    id: r.ID,
    dh: r.DH,
    tipo: r.TIPO,
    titulo: r.TITULO,
    corpo: r.CORPO,
    commit: r.COMMIT_HASH,
    publicado: r.FG_PUBLICADO,
    usuario: r.SGUSUARIO,
  };
}

function handleErro(res, e, fallback) {
  console.error('[sistema/novidades]', e);
  const msg = String(e.message || e);
  if (/SISTEMA_NOVIDADE/i.test(msg) && /does not exist|não existe/i.test(msg)) {
    return res.status(503).json({
      error: 'Tabela de novidades ainda não criada. Aplique sistema_novidades_deploy_postgres.sql.',
    });
  }
  const status = e.status || 500;
  return res.status(status).json({ error: e.message || fallback });
}

function sgUsuarioReq(req) {
  return (
    (req.user && (req.user.login || req.user.SGUSUARIO || req.user.sgUsuario)) ||
    req.headers['user-login'] ||
    null
  );
}

/** GET /api/sistema/novidades?limit=10 — só publicadas (home / painel) */
router.get('/novidades', towerAuthAndTenant, async (req, res) => {
  try {
    const rows = await novidades.listarPublicadas(req.query.limit);
    res.json({ success: true, novidades: rows.map(toDto) });
  } catch (e) {
    const msg = String(e.message || e);
    if (/SISTEMA_NOVIDADE/i.test(msg) && /does not exist|não existe/i.test(msg)) {
      return res.json({
        success: true,
        novidades: [],
        aviso: 'Tabela de novidades ainda não criada neste banco.',
      });
    }
    handleErro(res, e, 'Erro ao listar novidades.');
  }
});

/** GET /api/sistema/novidades/admin — todas (admin) */
router.get('/novidades/admin', towerAuthAndTenant, async (req, res) => {
  try {
    const rows = await novidades.listarAdmin({
      tipo: req.query.tipo,
      publicado: req.query.publicado,
      q: req.query.q,
      limit: req.query.limit,
    });
    res.json({ success: true, novidades: rows.map(toDto) });
  } catch (e) {
    handleErro(res, e, 'Erro ao listar novidades (admin).');
  }
});

/** POST /api/sistema/novidades */
router.post('/novidades', towerAuthAndTenant, async (req, res) => {
  try {
    const body = req.body || {};
    const row = await novidades.criar({
      tipo: body.tipo,
      titulo: body.titulo,
      corpo: body.corpo,
      fgPublicado: body.publicado != null ? body.publicado : body.fgPublicado,
      sgUsuario: sgUsuarioReq(req),
      commitHash: body.commit,
    });
    res.status(201).json({ success: true, novidade: toDto(row) });
  } catch (e) {
    handleErro(res, e, 'Erro ao criar novidade.');
  }
});

/** PUT /api/sistema/novidades/:id */
router.put('/novidades/:id', towerAuthAndTenant, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const body = req.body || {};
    const row = await novidades.atualizar(id, {
      tipo: body.tipo,
      titulo: body.titulo,
      corpo: body.corpo,
      fgPublicado: body.publicado != null ? body.publicado : body.fgPublicado,
      commitHash: body.commit,
    });
    res.json({ success: true, novidade: toDto(row) });
  } catch (e) {
    handleErro(res, e, 'Erro ao atualizar novidade.');
  }
});

/** PATCH /api/sistema/novidades/:id/publicado  body: { publicado: 'S'|'N' } */
router.patch('/novidades/:id/publicado', towerAuthAndTenant, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const pub =
      (req.body && (req.body.publicado != null ? req.body.publicado : req.body.fgPublicado)) ||
      null;
    const row = await novidades.setPublicado(id, pub);
    res.json({ success: true, novidade: toDto(row) });
  } catch (e) {
    handleErro(res, e, 'Erro ao alterar publicação.');
  }
});

/** DELETE /api/sistema/novidades/:id */
router.delete('/novidades/:id', towerAuthAndTenant, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    await novidades.excluir(id);
    res.json({ success: true });
  } catch (e) {
    handleErro(res, e, 'Erro ao excluir novidade.');
  }
});

module.exports = router;
