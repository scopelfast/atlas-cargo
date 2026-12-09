'use strict';

const express = require('express');
const ctrl = require('../controllers/wms-acondicionamento.controller');
const palete = require('../controllers/wms-palete.controller');
const { towerAuthAndTenant } = require('../middleware/tower-auth-chain.middleware');

const router = express.Router();

router.use(towerAuthAndTenant);

router.post('/wms/paletes/mover', palete.mover);
router.post('/wms/paletes/reacondicionar', palete.reacondicionar);
router.get('/wms/paletes', palete.listar);
router.get('/wms/paletes/:codigo', palete.buscar);
router.get('/wms/acondicionamento/pendentes', ctrl.pendentes);
router.get('/wms/acondicionamento/endereco', ctrl.endereco);
router.get('/wms/acondicionamento/etiquetas-palete', ctrl.listarEtiquetas);
router.post('/wms/acondicionamento/etiquetas-palete', ctrl.gerarEtiquetas);

module.exports = router;
