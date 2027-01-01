// E4 Audit, Reporting & Requirements Management Engine - tests (Sprint 3, Gate 4)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startHarness, observe, writeResults } = require('./helpers');

let h;
let T = {};
let id;
before(async () => {
  h = await startHarness();
  for (const u of ['admin', 'manager', 'receiving', 'warehouse', 'order', 'dispatch']) T[u] = await h.token(u);
  id = await h.ids();
});
after(async () => {
  writeResults('e4-audit.json');
  await h.close();
});

const txn = (body, who = 'manager', headers) => h.api('POST', '/transactions', body, T[who], undefined, headers);
const SEED_LEDGER_ROWS = 26; // opening stock loaded by data.sql (no API request, so no audit row)

test('TC-E4-01 E2->E4: every ledger row written through the API has exactly one audit row', async () => {
  for (let i = 0; i < 3; i++) {
    await txn({ type: 'STOCK_IN', product_id: id.product('GRO-STA-004'), bin_id: id.bin('DRY-A-04'), batch_id: id.batch('B-SUG-1015'), quantity: 1, idempotency_key: `e4-in-${i}` }, 'receiving');
  }
  await txn({ type: 'TRANSFER', product_id: id.product('GRO-STA-004'), bin_id: id.bin('DRY-A-04'), to_bin_id: id.bin('DRY-A-05'), batch_id: id.batch('B-SUG-1015'), quantity: 2, idempotency_key: 'e4-xfer' }, 'warehouse');
  const r = await h.db.getOne(`SELECT
      (SELECT COUNT(*) FROM stock_ledger WHERE ledger_id > ${SEED_LEDGER_ROWS}) AS ledger,
      (SELECT COUNT(*) FROM audit_log WHERE entity_type = 'STOCK_LEDGER') AS audit,
      (SELECT COUNT(*) FROM stock_ledger l WHERE l.ledger_id > ${SEED_LEDGER_ROWS} AND NOT EXISTS
         (SELECT 1 FROM audit_log a WHERE a.entity_type = 'STOCK_LEDGER' AND a.entity_id = CAST(l.ledger_id AS CHAR))) AS missing`);
  observe('TC-E4-01', r);
  assert.equal(r.ledger, 5); // 3 stock-in + 2 transfer legs
  assert.equal(r.audit, 5);
  assert.equal(r.missing, 0);
});

test('TC-E4-02 append-only: UPDATE and DELETE on audit_log are refused by the database', async () => {
  let upd;
  let del;
  try { await h.db.runQuery("UPDATE audit_log SET action = 'TAMPERED' WHERE log_id = 1"); } catch (e) { upd = e.sqlMessage; }
  try { await h.db.runQuery('DELETE FROM audit_log WHERE log_id = 1'); } catch (e) { del = e.sqlMessage; }
  const triggers = (await h.api('GET', '/health')).body.db.triggersInstalled;
  observe('TC-E4-02', { update: upd, delete: del, triggersInstalled: triggers });
  assert.match(upd, /append-only/);
  assert.match(del, /append-only/);
});

test('TC-E4-03 correlation ID: one dispatch request -> ledger, order and dispatch-note audit rows share its ID', async () => {
  const o = (await h.api('POST', '/orders', { customer_ref: 'CORR-TEST', lines: [{ product_id: id.product('GRO-BEV-003'), quantity: 4 }] }, T.order)).body;
  await h.api('POST', `/orders/${o.order_id}/allocate`, undefined, T.order);
  await h.api('POST', `/orders/${o.order_id}/pick`, undefined, T.warehouse);
  await h.api('POST', `/orders/${o.order_id}/pack`, undefined, T.dispatch);
  const corr = 'TC-E4-03-dispatch-0001';
  const d = await h.api('POST', `/orders/${o.order_id}/dispatch`, undefined, T.dispatch, undefined, { 'X-Correlation-Id': corr });
  const rows = (await h.api('GET', `/reports/audit?correlation_id=${corr}`, undefined, T.manager)).body;
  observe('TC-E4-03', { dispatch: d.status, echoedHeader: d.correlationId, auditRows: rows.map((r) => `${r.engine} ${r.entity_type} ${r.action}`).reverse(), users: [...new Set(rows.map((r) => r.username))] });
  assert.equal(d.correlationId, corr);
  const kinds = rows.map((r) => `${r.engine}:${r.entity_type}:${r.action}`);
  assert.ok(kinds.includes('E2:STOCK_LEDGER:STOCK_OUT'));
  assert.ok(kinds.includes('E3:DISPATCH_NOTE:CREATED'));
  assert.ok(kinds.includes('E3:ORDER:STATUS_CHANGED'));
  assert.deepEqual([...new Set(rows.map((r) => r.username))], ['dispatch']);
});

test('TC-E4-04 rollback: a rejected transaction leaves no audit row', async () => {
  const corr = 'TC-E4-04-rejected-0001';
  const r = await txn({ type: 'STOCK_OUT', product_id: id.product('GRO-STA-001'), bin_id: id.bin('DRY-A-01'), batch_id: id.batch('B-RICE-1102'), quantity: 99999, idempotency_key: 'e4-reject' }, 'dispatch', { 'X-Correlation-Id': corr });
  const rows = await h.db.getAll('SELECT * FROM audit_log WHERE correlation_id = ?', [corr]);
  observe('TC-E4-04', { status: r.status, bodyCorrelation: r.body.correlation_id, auditRows: rows.length });
  assert.equal(r.status, 422);
  assert.equal(r.body.correlation_id, corr);
  assert.equal(rows.length, 0);
});

test('TC-E4-05 reports: stock movement report: totals equal the ledger; bad dates -> 400', async () => {
  const pid = id.product('GRO-STA-004');
  const rep = (await h.api('GET', `/reports/stock-movement?product_id=${pid}`, undefined, T.manager)).body;
  const sums = await h.db.getOne('SELECT CAST(SUM(GREATEST(quantity,0)) AS SIGNED) AS i, CAST(SUM(GREATEST(-quantity,0)) AS SIGNED) AS o FROM stock_ledger WHERE product_id = ?', [pid]);
  const bad = await h.api('GET', '/reports/stock-movement?from=2026-13-40', undefined, T.manager);
  const reversed = await h.api('GET', '/reports/stock-movement?from=2026-12-01&to=2026-01-01', undefined, T.manager);
  observe('TC-E4-05', { summary: { entries: rep.summary.entries, total_in: rep.summary.total_in, total_out: rep.summary.total_out, net: rep.summary.net }, ledger: sums, badDate: bad.status, reversedRange: reversed.status });
  assert.equal(rep.summary.total_in, sums.i);
  assert.equal(rep.summary.total_out, sums.o);
  assert.equal(bad.status, 400);
  assert.equal(reversed.status, 400);
});

test('TC-E4-06 reports: order history and bin utilisation reports agree with stored data', async () => {
  const oh = (await h.api('GET', '/reports/order-history', undefined, T.manager)).body;
  const bu = (await h.api('GET', '/reports/bin-utilisation', undefined, T.manager)).body;
  const fill = await h.db.getOne('SELECT CAST(SUM(current_fill) AS SIGNED) AS f, CAST(SUM(capacity) AS SIGNED) AS c FROM bins');
  const reportFill = bu.summary.by_storage.reduce((s, x) => s + x.fill, 0);
  observe('TC-E4-06', { orders: oh.summary.orders, by_status: oh.summary.by_status, fill_rate_pct: oh.summary.fill_rate_pct, bins: bu.summary.bins, fill: [reportFill, fill.f] });
  assert.equal(oh.summary.orders, 1);
  assert.equal(oh.summary.fill_rate_pct, 100);
  assert.equal(bu.summary.bins, 28);
  assert.equal(reportFill, fill.f);
});

test('TC-E4-07 E1->E4 alerts: low-stock raised when stock crosses the reorder level, resolved after restock, never duplicated', async () => {
  const pid = id.product('GRO-BEV-002'); // filter coffee: 90 on hand, reorder level 30
  const open = () => h.db.getAll("SELECT alert_id FROM alerts WHERE open_key = ?", [`LOW:${pid}`]);
  const before = (await open()).length;
  // 5 simultaneous dispatches of 12 -> 90 - 60 = 30 (= reorder level)
  await Promise.all(Array.from({ length: 5 }, (_, i) => txn({ type: 'STOCK_OUT', product_id: pid, bin_id: id.bin('DRY-D-02'), batch_id: id.batch('B-COF-1008'), quantity: 12, idempotency_key: `e4-low-${i}` }, 'dispatch')));
  const raised = (await open()).length;
  const all = (await h.db.getOne("SELECT COUNT(*) AS n FROM alerts WHERE alert_type = 'LOW_STOCK' AND product_id = ?", [pid])).n;
  await txn({ type: 'STOCK_IN', product_id: pid, bin_id: id.bin('DRY-D-02'), batch_id: id.batch('B-COF-1008'), quantity: 40, idempotency_key: 'e4-low-restock' }, 'receiving');
  const afterRestock = (await open()).length;
  const resolved = await h.db.getOne("SELECT status FROM alerts WHERE alert_type = 'LOW_STOCK' AND product_id = ? ORDER BY alert_id DESC LIMIT 1", [pid]);
  observe('TC-E4-07', { openBefore: before, openAfterDispatches: raised, lowStockAlertsCreated: all, openAfterRestock: afterRestock, lastStatus: resolved.status });
  assert.equal(before, 0);
  assert.equal(raised, 1);
  assert.equal(all, 1);
  assert.equal(afterRestock, 0);
  assert.equal(resolved.status, 'RESOLVED');
});

test('TC-E4-08 expiry alerts: expired curd and soon-expiring milk batches are flagged', async () => {
  const list = (await h.api('GET', '/reports/alerts?status=OPEN', undefined, T.dispatch)).body;
  const pick = (t) => list.filter((a) => a.alert_type === t).map((a) => a.batch_number).sort();
  observe('TC-E4-08', { status: 200, EXPIRED: pick('EXPIRED'), EXPIRY_SOON: pick('EXPIRY_SOON'), OUT_OF_STOCK: list.filter((a) => a.alert_type === 'OUT_OF_STOCK').map((a) => a.sku) });
  assert.deepEqual(pick('EXPIRED'), ['B-CRD-1115']);
  assert.ok(pick('EXPIRY_SOON').includes('B-MLK-1116A'));
  assert.ok(list.some((a) => a.alert_type === 'OUT_OF_STOCK' && a.sku === 'GRO-PUL-002'));
});

test('TC-E4-09 FR7 roles: reports and audit for Admin/Manager only; alerts for any logged-in role; no token -> 401', async () => {
  const codes = {
    dispatchReport: (await h.api('GET', '/reports/stock-movement', undefined, T.dispatch)).status,
    warehouseAudit: (await h.api('GET', '/reports/audit', undefined, T.warehouse)).status,
    managerReport: (await h.api('GET', '/reports/stock-movement', undefined, T.manager)).status,
    adminAudit: (await h.api('GET', '/reports/audit', undefined, T.admin)).status,
    dispatchAlerts: (await h.api('GET', '/reports/alerts', undefined, T.dispatch)).status,
    noToken: (await h.api('GET', '/reports/summary')).status,
  };
  observe('TC-E4-09', codes);
  assert.deepEqual(codes, { dispatchReport: 403, warehouseAudit: 403, managerReport: 200, adminAudit: 200, dispatchAlerts: 200, noToken: 401 });
});

test('TC-E4-10 security audit: failed login is logged without the password; success logged with role', async () => {
  await h.api('POST', '/auth/login', { username: 'order', password: 'wrong-secret-xyz' });
  const failed = await h.db.getOne("SELECT new_value FROM audit_log WHERE action = 'LOGIN_FAILED' ORDER BY log_id DESC LIMIT 1");
  const ok = await h.db.getOne("SELECT new_value FROM audit_log WHERE action = 'LOGIN_SUCCESS' ORDER BY log_id DESC LIMIT 1");
  observe('TC-E4-10', { failed: failed.new_value, success: ok.new_value, passwordStored: failed.new_value.includes('wrong-secret-xyz') });
  assert.ok(!failed.new_value.includes('wrong-secret-xyz'));
  assert.match(ok.new_value, /role/);
});

test('TC-E4-11 traceability report: every FR/NFR row lists engine, code and tests', async () => {
  const r = await h.api('GET', '/reports/traceability', undefined, T.manager);
  const ids = r.body.map((x) => x.id);
  observe('TC-E4-11', { status: r.status, requirements: ids, missingFields: r.body.filter((x) => !x.engine || !x.code || !x.tests).map((x) => x.id) });
  assert.equal(r.status, 200);
  for (const req of ['FR1', 'FR2', 'FR3', 'FR4', 'FR5', 'FR6', 'FR7', 'FR8', 'FR9', 'Reports', 'NFR1', 'NFR2']) assert.ok(ids.includes(req), req);
});

test('TC-E4-12 reports paging: one page of rows, summary still covers every row; ledger, audit and alerts page too', async () => {
  const get = (url) => h.api('GET', url, undefined, T.manager);
  const fullMoves = await get('/reports/stock-movement');
  const pageMoves = await get('/reports/stock-movement?limit=5&offset=5');
  const fullOrders = await get('/reports/order-history');
  const pageOrders = await get('/reports/order-history?limit=1');
  const sum = (sign) => fullMoves.body.movements.filter((m) => m.quantity * sign > 0).reduce((s, m) => s + Math.abs(m.quantity), 0);
  const joined = {};
  for (const [name, url, key] of [['ledger', '/transactions', 'ledger_id'], ['audit', '/reports/audit', 'log_id'], ['alerts', '/reports/alerts', 'alert_id']]) {
    const both = await get(`${url}?limit=4`);
    const first = await get(`${url}?limit=2`);
    const second = await get(`${url}?limit=2&offset=2`);
    joined[name] = { total: Number(both.total), same: JSON.stringify(both.body.map((r) => r[key])) === JSON.stringify([...first.body, ...second.body].map((r) => r[key])) };
  }
  const bad = (await get('/reports/stock-movement?limit=x')).status;
  observe('TC-E4-12', { movements: fullMoves.body.movements.length, page: pageMoves.body.movements.length, total: pageMoves.total, orders: fullOrders.body.orders.length, orderPage: pageOrders.body.orders.length, joined, badLimit: bad });
  assert.deepEqual(pageMoves.body.movements, fullMoves.body.movements.slice(5, 10));
  assert.deepEqual(pageMoves.body.summary, fullMoves.body.summary);
  assert.equal(fullMoves.body.summary.total_in, sum(1));
  assert.equal(fullMoves.body.summary.total_out, sum(-1));
  assert.equal(pageMoves.total, String(fullMoves.body.movements.length));
  assert.equal(pageOrders.body.orders.length, 1);
  assert.deepEqual(pageOrders.body.summary, fullOrders.body.summary);
  for (const j of Object.values(joined)) assert.ok(j.same && j.total >= 4);
  assert.equal(bad, 400);
});

test('TC-E4-13 API documentation: docs/openapi.json lists exactly the routes the server has', async () => {
  const spec = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'docs', 'openapi.json'), 'utf-8'));
  const { engines } = require('../core/registry');
  const served = ['GET /api/health', 'GET /api/engines'];
  for (const e of engines) for (const [base, router] of e.routes) for (const layer of router.stack) {
    if (!layer.route) continue;
    const url = (base + (layer.route.path === '/' ? '' : layer.route.path)).replace(/:(\w+)/g, '{$1}');
    for (const m of Object.keys(layer.route.methods)) served.push(`${m.toUpperCase()} ${url}`);
  }
  const documented = Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p}`));
  observe('TC-E4-13', { served: served.length, documented: documented.length });
  assert.deepEqual(documented.sort(), served.sort());
});
