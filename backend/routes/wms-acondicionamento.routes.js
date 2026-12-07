'use strict';

const express = require('express');
const ctrl = require('../controllers/wms-acondicionamento.controller');
const { towerAuthAndTenant } = require('../middleware/tower-auth-chain.middleware');

const router = express.Router();

router.use(towerAuthAndTenant);

router.get('/wms/acondicionamento/pendentes', ctrl.pendentes);
router.get('/wms/acondicionamento/endereco', ctrl.endereco);
router.get('/wms/acondicionamento/etiquetas-palete', ctrl.listarEtiquetas);
router.post('/wms/acondicionamento/etiquetas-palete', ctrl.gerarEtiquetas);

module.exports = router;
