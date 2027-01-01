const { Router } = require('express');
const { wrap } = require('../../core/errors');
const { sendPage } = require('../../core/pagination');
const txn = require('./transactions.service');
const { requireAuth, requirePermission } = require('./middleware');

const router = Router();
router.use(requireAuth);

// POST /api/transactions - the only way to change stock.
// 200 committed | 400 invalid | 401/403 auth | 409 duplicate key (body.original) | 422 stock rule
// (status codes as approved in Sprint 1 section 4.19)
router.post('/', wrap(async (req, res) => {
  res.json(await txn.createTransaction(req.body, req.user));
}));

// Ledger (read-only; rows are never updated or deleted)
router.get('/', requirePermission('ledger.read'), wrap(async (req, res) => sendPage(res, await txn.listLedger(req.query))));
router.get('/:id', requirePermission('ledger.read'), wrap(async (req, res) => res.json(await txn.getLedgerEntry(req.params.id))));

module.exports = router;
