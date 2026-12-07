'use strict';

const express = require('express');
const ctrl = require('../controllers/wms-diagnostico-sku.controller');
const { towerAuthAndTenant } = require('../middleware/tower-auth-chain.middleware');

const router = express.Router();

router.use(towerAuthAndTenant);

/** Diagnóstico de SKU: por que esse produto não soma como NF encerrada.
 *  Espelha o script wms_diagnostico_nf_nao_soma_postgres.sql em JSON. */
router.get('/wms/diagnostico-sku', ctrl.diagnosticarSku);

module.exports = router;
