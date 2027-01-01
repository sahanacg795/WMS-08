// ====================================================================
// E4 - Reports. Read-only GROUP BY queries over data owned by
// E1, E2 and E3; E4 never writes their tables (Sprint 1 4.18, 4.20).
// ====================================================================
const fs = require('fs');
const path = require('path');
const { getAll, getOne } = require('../../db/init');
const { HttpError } = require('../../core/errors');
const { parsePage } = require('../../core/pagination');

const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

function range({ from, to }) {
  if (from && !isDate(from)) throw new HttpError(400, 'from must be YYYY-MM-DD');
  if (to && !isDate(to)) throw new HttpError(400, 'to must be YYYY-MM-DD');
  if (from && to && to < from) throw new HttpError(400, 'to cannot be before from');
  return { from: from || '1970-01-01', to: to || '2999-12-31' };
}

// limit / offset page the detail rows only; `summary` always covers every
// matching row, so totals do not change from page to page.
const pageSql = (page) => (page ? ' LIMIT ? OFFSET ?' : '');
const pageParams = (page) => (page ? [page.limit, page.offset] : []);

// GET /api/reports/stock-movement?product_id=&from=&to=&limit=&offset=   (Sprint 1 4.19)
async function stockMovement(q = {}) {
  const page = parsePage(q);
  const { from, to } = range(q);
  let where = 'l.created_at >= ? AND l.created_at < DATE_ADD(?, INTERVAL 1 DAY)';
  const params = [from, to];
  if (q.product_id) { where += ' AND l.product_id = ?'; params.push(Number(q.product_id)); }
  const movements = await getAll(
    `SELECT l.ledger_id, l.transaction_type AS type, l.quantity, l.balance_after, l.reference_type, l.reference_id,
            p.sku, p.name AS product_name, bn.location_code, b.batch_number, u.username AS user, l.created_at AS timestamp
     FROM stock_ledger l
     JOIN products p ON p.product_id = l.product_id
     JOIN bins bn ON bn.bin_id = l.bin_id
     LEFT JOIN batches b ON b.batch_id = l.batch_id
     JOIN users u ON u.user_id = l.user_id
     WHERE ${where} ORDER BY l.ledger_id${pageSql(page)}`, [...params, ...pageParams(page)]);
  const byType = await getAll(
    `SELECT l.transaction_type AS type, COUNT(*) AS entries, CAST(SUM(l.quantity) AS SIGNED) AS quantity
     FROM stock_ledger l WHERE ${where} GROUP BY l.transaction_type ORDER BY l.transaction_type`, params);
  const { entries, total_in, total_out } = await getOne(
    `SELECT COUNT(*) AS entries,
            CAST(COALESCE(SUM(GREATEST(l.quantity, 0)), 0) AS SIGNED) AS total_in,
            CAST(COALESCE(SUM(GREATEST(-l.quantity, 0)), 0) AS SIGNED) AS total_out
     FROM stock_ledger l WHERE ${where}`, params);
  return { from, to, product_id: q.product_id ? Number(q.product_id) : null, movements,
    summary: { entries, total_in, total_out, net: total_in - total_out, by_type: byType } };
}

// GET /api/reports/order-history?from=&to=&status=&limit=&offset=
async function orderHistory(q = {}) {
  const page = parsePage(q);
  const { from, to } = range(q);
  let where = 'o.created_at >= ? AND o.created_at < DATE_ADD(?, INTERVAL 1 DAY)';
  const params = [from, to];
  if (q.status) { where += ' AND o.status = ?'; params.push(String(q.status).toUpperCase()); }
  const orders = await getAll(
    `SELECT o.order_id, o.customer_ref, o.priority, o.status, o.created_at, u.username AS created_by,
            CAST(SUM(ol.requested_qty) AS SIGNED) AS requested_units,
            CAST(SUM(ol.fulfilled_qty) AS SIGNED) AS fulfilled_units,
            CAST(SUM(ol.backordered_qty) AS SIGNED) AS backordered_units,
            CAST(SUM(ol.returned_qty) AS SIGNED) AS returned_units,
            (SELECT COUNT(*) FROM dispatch_notes d WHERE d.order_id = o.order_id) AS dispatch_notes
     FROM customer_orders o
     JOIN order_lines ol ON ol.order_id = o.order_id
     JOIN users u ON u.user_id = o.created_by
     WHERE ${where}
     GROUP BY o.order_id, o.customer_ref, o.priority, o.status, o.created_at, u.username
     ORDER BY o.order_id DESC${pageSql(page)}`, [...params, ...pageParams(page)]);
  const byStatus = await getAll(
    `SELECT o.status, COUNT(*) AS orders FROM customer_orders o WHERE ${where} GROUP BY o.status ORDER BY o.status`, params);
  const t = await getOne(
    `SELECT COUNT(DISTINCT o.order_id) AS orders,
            CAST(COALESCE(SUM(ol.requested_qty), 0) AS SIGNED) AS requested,
            CAST(COALESCE(SUM(ol.fulfilled_qty), 0) AS SIGNED) AS fulfilled,
            CAST(COALESCE(SUM(ol.backordered_qty), 0) AS SIGNED) AS backordered,
            CAST(COALESCE(SUM(ol.returned_qty), 0) AS SIGNED) AS returned
     FROM customer_orders o JOIN order_lines ol ON ol.order_id = o.order_id WHERE ${where}`, params);
  return { from, to, orders, summary: {
    orders: t.orders, by_status: byStatus, requested_units: t.requested, fulfilled_units: t.fulfilled,
    backordered_units: t.backordered, returned_units: t.returned,
    fill_rate_pct: t.requested ? Math.round((t.fulfilled / t.requested) * 1000) / 10 : null,
  } };
}

// GET /api/reports/bin-utilisation
async function binUtilisation() {
  const bins = await getAll(
    `SELECT b.bin_id, b.location_code, b.zone_name, b.storage_type, b.capacity, b.current_fill,
            ROUND(b.current_fill * 100 / b.capacity, 1) AS utilisation_pct,
            CAST(COALESCE(SUM(s.reserved_qty), 0) AS SIGNED) AS reserved_units
     FROM bins b LEFT JOIN stock_balance s ON s.bin_id = b.bin_id
     GROUP BY b.bin_id, b.location_code, b.zone_name, b.storage_type, b.capacity, b.current_fill
     ORDER BY utilisation_pct DESC, b.location_code`);
  const byStorage = await getAll(
    `SELECT storage_type, COUNT(*) AS bins, CAST(SUM(capacity) AS SIGNED) AS capacity, CAST(SUM(current_fill) AS SIGNED) AS fill,
            ROUND(SUM(current_fill) * 100 / SUM(capacity), 1) AS utilisation_pct
     FROM bins GROUP BY storage_type ORDER BY storage_type`);
  return { bins, summary: { bins: bins.length, by_storage: byStorage,
    full_bins: bins.filter((b) => Number(b.utilisation_pct) >= 90).length, empty_bins: bins.filter((b) => b.current_fill === 0).length } };
}

// GET /api/reports/traceability - requirement -> engine -> code -> tests,
// with which listed tests have a recorded result (tests/results/*.json).
function traceability() {
  const file = path.join(__dirname, '..', '..', '..', 'docs', 'traceability.json');
  if (!fs.existsSync(file)) throw new HttpError(404, 'docs/traceability.json not found');
  const rtm = JSON.parse(fs.readFileSync(file, 'utf-8'));
  const resultsDir = path.join(__dirname, '..', '..', 'tests', 'results');
  const observed = new Set();
  if (fs.existsSync(resultsDir)) {
    for (const f of fs.readdirSync(resultsDir).filter((x) => x.endsWith('.json'))) {
      try {
        const data = JSON.parse(fs.readFileSync(path.join(resultsDir, f), 'utf-8'));
        if (Array.isArray(data)) for (const o of data) if (o.id) observed.add(o.id);
        else if (data && data.NFR1) for (const k of ['NFR1', 'NFR2']) if (data[k]) observed.add(`KPI-${k}`); // kpi.json
      } catch { /* ignore unreadable result files */ }
    }
  }
  return rtm.map((r) => ({ ...r, tests_with_recorded_result: (r.tests || []).filter((t) => observed.has(t)) }));
}

async function summary() {
  const [ledger, orders, openAlerts, audit] = await Promise.all([
    getOne('SELECT COUNT(*) AS n FROM stock_ledger'),
    getOne('SELECT COUNT(*) AS n FROM customer_orders'),
    getOne("SELECT COUNT(*) AS n FROM alerts WHERE status = 'OPEN'"),
    getOne('SELECT COUNT(*) AS n FROM audit_log'),
  ]);
  return { ledger_entries: ledger.n, orders: orders.n, open_alerts: openAlerts.n, audit_entries: audit.n };
}

module.exports = { stockMovement, orderHistory, binUtilisation, traceability, summary };
