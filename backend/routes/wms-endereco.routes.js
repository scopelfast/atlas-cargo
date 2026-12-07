'use strict';

const express = require('express');
const ctrl = require('../controllers/wms-endereco.controller');
const { towerAuthAndTenant } = require('../middleware/tower-auth-chain.middleware');

const router = express.Router();

router.use(towerAuthAndTenant);

router.get('/wms/depositos', ctrl.listarDepositos);
router.post('/wms/depositos', ctrl.criarDeposito);
router.put('/wms/depositos/:id', ctrl.atualizarDeposito);
router.delete('/wms/depositos/:id', ctrl.excluirDeposito);

router.get('/wms/enderecos/cena3d', ctrl.cena3d);
router.get('/wms/enderecos/mapa', ctrl.mapa);
router.get('/wms/enderecos/locais', ctrl.locais);
router.get('/wms/enderecos/produto/:cdProduto', ctrl.enderecosDoProduto);
router.get('/wms/enderecos', ctrl.listarEnderecos);
router.post('/wms/enderecos/gerar-massa/preview', ctrl.previsualizarGrade);
router.post('/wms/enderecos/gerar-massa', ctrl.gerarEmMassa);
router.post('/wms/enderecos', ctrl.criarEndereco);
router.get('/wms/enderecos/:id/produtos', ctrl.produtosDoEndereco);
router.post('/wms/enderecos/:id/produtos', ctrl.associar);
router.delete('/wms/enderecos/:id/produtos/:cdProduto', ctrl.desassociar);
router.put('/wms/enderecos/:id', ctrl.atualizarEndereco);
router.delete('/wms/enderecos/:id', ctrl.excluirEndereco);

module.exports = router;
