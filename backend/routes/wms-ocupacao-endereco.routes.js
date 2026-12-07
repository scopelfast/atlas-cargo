'use strict';

const express = require('express');
const ctrl = require('../controllers/wms-ocupacao-endereco.controller');
const { towerAuthAndTenant } = require('../middleware/tower-auth-chain.middleware');

const router = express.Router();

router.use(towerAuthAndTenant);

router.post('/wms/ocupacao/alocar', ctrl.alocar);
router.post('/wms/ocupacao/retirar', ctrl.retirar);
router.get('/wms/ocupacao/sugestao', ctrl.sugestao);
router.get('/wms/ocupacao', ctrl.listar);
router.get('/wms/enderecos/:id/ocupacao', ctrl.porEndereco);

module.exports = router;
