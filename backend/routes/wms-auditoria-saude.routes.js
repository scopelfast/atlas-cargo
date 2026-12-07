'use strict';

const express = require('express');
const ctrl = require('../controllers/wms-auditoria-saude.controller');
const { towerAuthAndTenant } = require('../middleware/tower-auth-chain.middleware');

const router = express.Router();

router.use(towerAuthAndTenant);

/** Auditoria de saúde do estoque (varredura de todo o tenant).
 *
 *  JSON:  GET /api/wms/auditoria-saude
 *  HTML:  GET /api/wms/auditoria-saude.html
 *
 *  Filtros (querystring):
 *    - cdDono : número (opcional) — limita a um dono.
 *    - dias   : inteiro (default 7) — corte para "NF aberta antiga".
 */
router.get('/wms/auditoria-saude.html', ctrl.auditarHtml);
router.get('/wms/auditoria-saude', ctrl.auditarJson);

module.exports = router;
