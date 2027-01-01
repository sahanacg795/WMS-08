// E1 - Inventory Management Engine routes. Reads: any logged-in role.
// Writes: master.write (products, categories, bins) / batch.write (batches).
const { Router } = require('express');
const { wrap } = require('../../core/errors');
const { requireAuth, requirePermission } = require('../e2-transaction/middleware');
const { sendPage } = require('../../core/pagination');
const products = require('./products.service');
const catalog = require('./catalog.service');
const bins = require('./bins.service');
const batches = require('./batches.service');
const stock = require('./stock.service');
const receiving = require('./receiving.service');
const { UNITS, STORAGE_TYPES, EXPIRY_ALERT_DAYS } = require('./constants');

const master = requirePermission('master.write');

// /api/products
const productRouter = Router();
productRouter.use(requireAuth);
productRouter.get('/', wrap(async (req, res) => {
  if (req.query.sku !== undefined) return res.json(await products.getBySku(req.query.sku)); // Sprint 1 API: ?sku=...
  return sendPage(res, await products.listPage(req.query));
}));
productRouter.get('/stats', wrap(async (_req, res) => res.json(await products.stats())));
productRouter.get('/meta', (_req, res) => res.json({ units: UNITS, storageTypes: STORAGE_TYPES, expiryAlertDays: EXPIRY_ALERT_DAYS }));
productRouter.get('/sku/:sku', wrap(async (req, res) => res.json(await products.getBySku(req.params.sku))));
productRouter.get('/:id', wrap(async (req, res) => res.json(await products.get(req.params.id))));
productRouter.post('/', master, wrap(async (req, res) => res.status(201).json(await products.create(req.body))));
productRouter.put('/:id', master, wrap(async (req, res) => res.json(await products.update(req.params.id, req.body))));
productRouter.delete('/:id', master, wrap(async (req, res) => {
  await products.remove(req.params.id);
  res.json({ message: 'Product deleted' });
}));

// /api/categories
const categoryRouter = Router();
categoryRouter.use(requireAuth);
categoryRouter.get('/', wrap(async (_req, res) => res.json(await catalog.list())));
categoryRouter.get('/:id', wrap(async (req, res) => res.json(await catalog.get(req.params.id))));
categoryRouter.post('/', master, wrap(async (req, res) => res.status(201).json(await catalog.create(req.body))));
categoryRouter.put('/:id', master, wrap(async (req, res) => res.json(await catalog.update(req.params.id, req.body))));
categoryRouter.delete('/:id', master, wrap(async (req, res) => {
  await catalog.remove(req.params.id);
  res.json({ message: 'Category deleted' });
}));

// /api/bins
const binRouter = Router();
binRouter.use(requireAuth);
binRouter.get('/', wrap(async (req, res) => res.json(await bins.list(req.query))));
binRouter.get('/:id', wrap(async (req, res) => res.json(await bins.get(req.params.id))));
binRouter.post('/', master, wrap(async (req, res) => res.status(201).json(await bins.create(req.body))));
binRouter.put('/:id', master, wrap(async (req, res) => res.json(await bins.update(req.params.id, req.body))));
binRouter.delete('/:id', master, wrap(async (req, res) => {
  await bins.remove(req.params.id);
  res.json({ message: 'Bin deleted' });
}));

// /api/batches
const batchRouter = Router();
batchRouter.use(requireAuth);
batchRouter.get('/', wrap(async (req, res) => res.json(await batches.list(req.query))));
batchRouter.get('/:id', wrap(async (req, res) => res.json(await batches.get(req.params.id))));
batchRouter.post('/', requirePermission('batch.write'), wrap(async (req, res) => res.status(201).json(await batches.create(req.body))));

// /api/stock
const stockRouter = Router();
stockRouter.use(requireAuth);
stockRouter.get('/availability', wrap(async (req, res) => res.json(await stock.availability(req.query))));
stockRouter.get('/fefo', wrap(async (req, res) => res.json(await stock.fefoAllocate(req.query))));

// FR6 receiving: /api/suppliers, /api/purchase-orders, /api/asns
const recv = requirePermission('receiving.write');
const supplierRouter = Router();
supplierRouter.use(requireAuth);
supplierRouter.get('/', wrap(async (_req, res) => res.json(await receiving.listSuppliers())));
supplierRouter.post('/', recv, wrap(async (req, res) => res.status(201).json(await receiving.createSupplier(req.body))));

const poRouter = Router();
poRouter.use(requireAuth);
poRouter.get('/', wrap(async (req, res) => res.json(await receiving.listPOs(req.query))));
poRouter.get('/:id', wrap(async (req, res) => res.json(await receiving.getPO(req.params.id))));
poRouter.post('/', recv, wrap(async (req, res) => res.status(201).json(await receiving.createPO(req.body, req.user))));
poRouter.post('/:id/send', recv, wrap(async (req, res) => res.json(await receiving.sendPO(req.params.id))));
poRouter.post('/:id/asn', recv, wrap(async (req, res) => res.status(201).json(await receiving.createASN(req.params.id, req.body))));
poRouter.post('/:id/close', recv, wrap(async (req, res) => res.json(await receiving.closePO(req.params.id))));

const asnRouter = Router();
asnRouter.use(requireAuth);
asnRouter.post('/:id/arrive', recv, wrap(async (req, res) => res.json(await receiving.arriveASN(req.params.id, req.body))));
asnRouter.post('/:id/grn', recv, wrap(async (req, res) => res.status(201).json(await receiving.createGRN(req.params.id, req.body, req.user))));

module.exports = { productRouter, categoryRouter, binRouter, batchRouter, stockRouter, supplierRouter, poRouter, asnRouter };
