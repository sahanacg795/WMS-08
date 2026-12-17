// E3 routes: /api/orders. Roles per Sprint 1 4.20: Order staff create and
// manage orders, Warehouse staff pick, Dispatch staff pack and dispatch.
const { Router } = require('express');
const { wrap } = require('../../core/errors');
const { requireAuth, requirePermission } = require('../e2-transaction/middleware');
const orders = require('./orders.service');

const router = Router();
router.use(requireAuth);

router.get('/', wrap(async (req, res) => res.json(await orders.listOrders(req.query))));
router.get('/queue', wrap(async (_req, res) => res.json(await orders.queue())));
router.get('/:id', wrap(async (req, res) => res.json(await orders.getOrder(req.params.id))));
router.post('/', requirePermission('order.create'), wrap(async (req, res) => res.status(201).json(await orders.createOrder(req.body, req.user))));
router.post('/process-next', requirePermission('order.allocate'), wrap(async (_req, res) => res.json(await orders.processNext())));
router.post('/:id/allocate', requirePermission('order.allocate'), wrap(async (req, res) => res.json(await orders.allocate(req.params.id))));
router.post('/:id/pick', requirePermission('order.pick'), wrap(async (req, res) => res.json(await orders.pick(req.params.id, req.body, req.user))));
router.post('/:id/pack', requirePermission('order.pack'), wrap(async (req, res) => res.json(await orders.pack(req.params.id))));
router.post('/:id/dispatch', requirePermission('order.dispatch'), wrap(async (req, res) => res.json(await orders.dispatch(req.params.id, req.user))));
router.post('/:id/returns', requirePermission('order.return'), wrap(async (req, res) => res.status(201).json(await orders.createReturn(req.params.id, req.body, req.user))));
router.post('/:id/cancel', requirePermission('order.cancel'), wrap(async (req, res) => res.json(await orders.cancel(req.params.id))));

module.exports = router;
