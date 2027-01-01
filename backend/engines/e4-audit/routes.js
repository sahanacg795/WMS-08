// E4 routes. Reports and the audit log: ADMIN and MANAGER (Sprint 1 4.20:
// "Manager can view all data and reports"). Alerts: any logged-in role.
const { Router } = require('express');
const { wrap } = require('../../core/errors');
const { requireAuth, requirePermission } = require('../e2-transaction/middleware');
const { sendPage } = require('../../core/pagination');
const reports = require('./reports.service');
const audit = require('./audit.service');
const alerts = require('./alerts.service');

const router = Router();
router.use(requireAuth);
// Reports keep their { rows, summary } body; the full row count is also sent as a header
const sendReport = (res, report, countKey) => res.set('X-Total-Count', String(report.summary[countKey])).json(report);
const canReport = requirePermission('reports.read');

router.get('/alerts', wrap(async (req, res) => {
  // Refresh expiry alerts before listing (E1 decides, E4 stores)
  await require('../e1-inventory/alerts').scanExpiry();
  sendPage(res, await alerts.list(req.query));
}));
router.get('/summary', canReport, wrap(async (_req, res) => res.json(await reports.summary())));
router.get('/stock-movement', canReport, wrap(async (req, res) => sendReport(res, await reports.stockMovement(req.query), 'entries')));
router.get('/order-history', canReport, wrap(async (req, res) => sendReport(res, await reports.orderHistory(req.query), 'orders')));
router.get('/bin-utilisation', canReport, wrap(async (_req, res) => res.json(await reports.binUtilisation())));
router.get('/audit', requirePermission('audit.read'), wrap(async (req, res) => sendPage(res, await audit.query(req.query))));
router.get('/traceability', canReport, wrap(async (_req, res) => res.json(reports.traceability())));

module.exports = router;
