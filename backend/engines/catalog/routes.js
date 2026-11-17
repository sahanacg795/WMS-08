const { Router } = require('express');
const { wrap } = require('../../core/errors');
const catalog = require('./service');

const router = Router();

router.get('/', wrap((_req, res) => res.json(catalog.list())));
router.get('/:id', wrap((req, res) => res.json(catalog.get(req.params.id))));
router.post('/', wrap((req, res) => res.status(201).json(catalog.create(req.body))));
router.put('/:id', wrap((req, res) => res.json(catalog.update(req.params.id, req.body))));
router.delete('/:id', wrap((req, res) => {
  catalog.remove(req.params.id);
  res.json({ message: 'Category deleted' });
}));

module.exports = router;
