const { Router } = require('express');
const { wrap } = require('../../core/errors');
const { save } = require('../../db/init');
const inventory = require('./service');

const router = Router();

// Fixed paths must stay above /:id
router.get('/', wrap((req, res) => res.json(inventory.list(req.query))));
router.get('/stats', wrap((_req, res) => res.json(inventory.stats())));
router.get('/meta', wrap((_req, res) => res.json({
  units: inventory.UNITS,
  storageTypes: inventory.STORAGE_TYPES,
  expiryAlertDays: inventory.EXPIRY_ALERT_DAYS,
})));
router.get('/fefo', wrap((req, res) => res.json(inventory.fefo(req.query.q))));

router.get('/:id', wrap((req, res) => res.json(inventory.get(req.params.id))));
router.post('/', wrap((req, res) => res.status(201).json(inventory.create(req.body))));
router.put('/:id', wrap((req, res) => res.json(inventory.update(req.params.id, req.body))));
router.delete('/:id', wrap((req, res) => {
  inventory.remove(req.params.id);
  res.json({ message: 'Product deleted' });
}));

// Stock movement: { delta: +10 | -10 }. Blocks negative stock and expired dispatch.
router.post('/:id/stock', wrap((req, res) => {
  inventory.adjustStock(req.params.id, req.body.delta);
  save();
  res.json(inventory.get(req.params.id));
}));

module.exports = router;
