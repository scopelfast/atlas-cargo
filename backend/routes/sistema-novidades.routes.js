'use strict';

const express = require('express');
const router = express.Router();
const { towerAuthAndTenant } = require('../middleware/tower-auth-chain.middleware');
const novidades = require('../services/sistema-novidades.service');

/** GET /api/sistema/novidades?limit=10 */
router.get('/novidades', towerAuthAndTenant, async (req, res) => {
  try {
    const rows = await novidades.listarPublicadas(req.query.limit);
    res.json({
      success: true,
      novidades: rows.map((r) => ({
        id: r.ID,
        dh: r.DH,
        tipo: r.TIPO,
        titulo: r.TITULO,
        corpo: r.CORPO,
        commit: r.COMMIT_HASH,
      })),
    });
  } catch (e) {
    console.error('[sistema/novidades]', e);
    const msg = String(e.message || e);
    if (/SISTEMA_NOVIDADE/i.test(msg) && /does not exist|não existe/i.test(msg)) {
      return res.json({ success: true, novidades: [], aviso: 'Tabela de novidades ainda não criada neste banco.' });
    }
    res.status(500).json({ error: 'Erro ao listar novidades.' });
  }
});

module.exports = router;
