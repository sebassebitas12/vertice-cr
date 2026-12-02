const express = require('express');
const catalogController = require('../controllers/catalogController');

const router = express.Router();

router.get('/catalog', catalogController.getCatalog);
router.get('/products', catalogController.getProducts);
router.get('/products/:slug', catalogController.getProductBySlug);
router.get('/supplies', catalogController.getSupplies);
router.get('/supplies/:skuOrId', catalogController.getSupplyDetail);
router.get('/geo/cr', catalogController.getCrGeo);
router.get('/exchange-rate', catalogController.getExchangeRate);

module.exports = router;
