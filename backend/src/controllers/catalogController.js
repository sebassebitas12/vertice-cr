const catalogService = require('../services/catalogService');
const haciendaService = require('../services/haciendaService');
const { CR_GEO } = require('../services/crGeoCatalog');

async function getCatalog(req, res, next) {
  try {
    const data = await catalogService.listCatalog(req.query);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function getProducts(req, res, next) {
  try {
    const data = await catalogService.listProducts3d(req.query);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function getProductBySlug(req, res, next) {
  try {
    const data = await catalogService.getProductBySlug(req.params.slug);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function getSupplies(req, res, next) {
  try {
    const data = await catalogService.listSupplies(req.query);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function getSupplyDetail(req, res, next) {
  try {
    const data = await catalogService.getSupplyDetail(req.params.skuOrId);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

function getCrGeo(_req, res) {
  res.status(200).json({ provinces: CR_GEO });
}

async function getExchangeRate(_req, res, next) {
  try {
    const rate = await haciendaService.getExchangeRate({ forceRefresh: false });
    res.status(200).json(rate);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getCatalog,
  getProducts,
  getProductBySlug,
  getSupplies,
  getSupplyDetail,
  getCrGeo,
  getExchangeRate,
};
