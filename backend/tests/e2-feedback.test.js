// E2 tests added from the AI Mentor feedback (S1/S2 technical reasoning,
// items 1-4, 12, 18, 19, 23, 31). Each test names the feedback item it covers.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mysql = require('mysql2/promise');
const { startHarness, observe, writeResults } = require('./helpers');

let h;
const T = {};
const ids = {};
let seq = 0;
const key = (p) => `${p}-${process.pid}-${++seq}`;

before(async () => {
  h = await startHarness();
  for (const u of ['manager', 'receiving', 'warehouse', 'dispatch']) T[u] = await h.token(u);
  const look = await h.ids();
  Object.assign(ids, {
    rice: look.product('GRO-STA-001'), binRice: look.bin('DRY-A-01'), bRice: look.batch('B-RICE-1102'),
    spareDry: look.bin('DRY-A-05'),
  });
});
after(async () => {
  writeResults('e2-feedback.json');
  await h.close();
});

const txn = (body, who = 'manager') => h.api('POST', '/transactions', body, T[who]);
const batchQty = async (batchId, binId) =>
  Number((await h.db.getOne('SELECT COALESCE(SUM(quantity),0) AS q FROM stock_ledger WHERE batch_id = ? AND bin_id = ?', [batchId, binId])).q);
const binFill = async (binId) => (await h.db.getOne('SELECT current_fill, capacity FROM bins WHERE bin_id = ?', [binId]));
const ledgerCount = async () => (await h.db.getOne('SELECT COUNT(*) AS n FROM stock_ledger')).n;

async function newBatch(number, binId) {
  const r = await h.api('POST', '/batches', {
    product_id: ids.rice, bin_id: binId, batch_number: number,
    manufacture_date: '2026-11-01', expiry_date: '2027-11-01'
  }, T.receiving);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id ?? r.body.batch_id;
}

test('TC-E2-19 items 1,2,23: two batches in one bin, parallel dispatch of the same batch -> batch never goes negative', async () => {
  // Batch A has 10, batch B has 20 in the same bin, so the (product, bin)
  // balance is 30. Only the batch-level check stops a 4th dispatch of 3 from A.
  ids.bA = await newBatch('B-T19-A', ids.spareDry);
  ids.bB = await newBatch('B-T19-B', ids.spareDry);
  assert.equal((await txn({ type: 'STOCK_IN', product_id: ids.rice, bin_id: ids.spareDry, batch_id: ids.bA, quantity: 10, idempotency_key: key('in-a') }, 'receiving')).status, 200);
  assert.equal((await txn({ type: 'STOCK_IN', product_id: ids.rice, bin_id: ids.spareDry, batch_id: ids.bB, quantity: 20, idempotency_key: key('in-b') }, 'receiving')).status, 200);
  const results = await Promise.all(Array.from({ length: 8 }, () =>
    txn({ type: 'STOCK_OUT', product_id: ids.rice, bin_id: ids.spareDry, batch_id: ids.bA, quantity: 3, idempotency_key: key('race-a') }, 'dispatch')));
  const codes = results.map((r) => r.status);
  const a = await batchQty(ids.bA, ids.spareDry);
  const b = await batchQty(ids.bB, ids.spareDry);
  observe('TC-E2-19', {
    input: 'A=10, B=20 in one bin; 8 parallel STOCK_OUT x3 from A', status200: codes.filter((c) => c === 200).length,
    status422: codes.filter((c) => c === 422).length, batchA_after: a, batchB_after: b
  });
  assert.equal(codes.filter((c) => c === 200).length, 3);
  assert.equal(codes.filter((c) => c === 422).length, 5);
  assert.equal(a, 1);
  assert.equal(b, 20);
  const inv = await h.invariants();
  assert.equal(inv.mismatchedBalances + inv.mismatchedBins + inv.negativeOrOverReserved, 0);
});

test('TC-E2-20 item 18: parallel put-away into a bin at 490/500 -> exactly 2 of 5 (+5 each) succeed', async () => {
  const { current_fill, capacity } = await binFill(ids.spareDry);
  const topUp = capacity - 10 - current_fill;
  assert.equal((await txn({ type: 'STOCK_IN', product_id: ids.rice, bin_id: ids.spareDry, batch_id: ids.bB, quantity: topUp, idempotency_key: key('fill') }, 'receiving')).status, 200);
  const results = await Promise.all(Array.from({ length: 5 }, () =>
    txn({ type: 'STOCK_IN', product_id: ids.rice, bin_id: ids.spareDry, batch_id: ids.bB, quantity: 5, idempotency_key: key('put') }, 'receiving')));
  const codes = results.map((r) => r.status);
  const after = await binFill(ids.spareDry);
  observe('TC-E2-20', { start: `${capacity - 10}/${capacity}`, status200: codes.filter((c) => c === 200).length, status422: codes.filter((c) => c === 422).length, end: `${after.current_fill}/${capacity}` });
  assert.equal(codes.filter((c) => c === 200).length, 2);
  assert.equal(codes.filter((c) => c === 422).length, 3);
  assert.equal(after.current_fill, capacity);
});

test('TC-E2-21 item 4: RETURN movement adds to the batch home bin; RETURN to another bin -> 400', async () => {
  const before = await batchQty(ids.bRice, ids.binRice);
  const fillBefore = (await binFill(ids.binRice)).current_fill;
  const ok = await txn({ type: 'RETURN', product_id: ids.rice, bin_id: ids.binRice, batch_id: ids.bRice, quantity: 4, reason: 'customer return', idempotency_key: key('ret') }, 'receiving');
  const wrong = await txn({ type: 'RETURN', product_id: ids.rice, bin_id: ids.spareDry, batch_id: ids.bRice, quantity: 4, idempotency_key: key('ret-bad') }, 'receiving');
  observe('TC-E2-21', {
    status: ok.status, type: ok.body.type, ledgerQuantity: ok.body.quantity, batch: [before, await batchQty(ids.bRice, ids.binRice)],
    binFill: [fillBefore, (await binFill(ids.binRice)).current_fill], wrongBin: wrong.status
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.type, 'RETURN');
  assert.equal(ok.body.quantity, 4);
  assert.equal(await batchQty(ids.bRice, ids.binRice), before + 4);
  assert.equal((await binFill(ids.binRice)).current_fill, fillBefore + 4);
  assert.equal(wrong.status, 400);
});

test('TC-E2-22 item 3: a forced InnoDB deadlock is rolled back and retried; both transactions commit once', async () => {
  // T1 locks bin X then Y, T2 locks Y then X, and each waits for the other's
  // first lock before taking its second. InnoDB picks a victim; withTransaction
  // rolls it back, waits a jittered backoff and runs it again.
  const [x, y] = [ids.binRice, ids.spareDry];
  const retriesBefore = h.db.stats().retries;
  const attempts = { t1: 0, t2: 0 };
  let release1, release2;
  const got1 = new Promise((r) => { release1 = r; });
  const got2 = new Promise((r) => { release2 = r; });
  const run = (name, first, second, mine, other) => h.db.withTransaction(async (conn) => {
    attempts[name] += 1;
    await conn.query('SELECT bin_id FROM bins WHERE bin_id = ? FOR UPDATE', [first]);
    if (attempts[name] === 1) { mine(); await other; }
    await conn.query('SELECT bin_id FROM bins WHERE bin_id = ? FOR UPDATE', [second]);
    return name;
  });
  const out = await Promise.allSettled([run('t1', x, y, release1, got2), run('t2', y, x, release2, got1)]);
  const retries = h.db.stats().retries - retriesBefore;
  observe('TC-E2-22', { outcomes: out.map((o) => o.status), attempts, retriesRecorded: retries });
  assert.deepEqual(out.map((o) => o.status), ['fulfilled', 'fulfilled']);
  assert.equal(attempts.t1 + attempts.t2, 3); // exactly one victim, retried once
  assert.equal(retries, 1);
});

test('TC-E2-23 items 19,31: retries exhausted on a held lock -> 503 + Retry-After, nothing written; same key later -> 200', async () => {
  const { host, port, user, password, database } = h.db.config;
  const holder = await mysql.createConnection({ host, port, user, password, database });
  await holder.query('START TRANSACTION');
  await holder.query('SELECT bin_id FROM bins WHERE bin_id = ? FOR UPDATE', [ids.binRice]);
  const n = await ledgerCount();
  const body = { type: 'STOCK_IN', product_id: ids.rice, bin_id: ids.binRice, batch_id: ids.bRice, quantity: 1, idempotency_key: key('busy') };
  const t0 = Date.now();
  const res = await fetch(`${h.serverAddress()}/transactions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${T.receiving}` }, body: JSON.stringify(body) });
  const waited = Date.now() - t0;
  const json = await res.json();
  await holder.query('ROLLBACK');
  await holder.end();
  const again = await txn(body, 'receiving');
  observe('TC-E2-23', { status: res.status, retryAfter: res.headers.get('retry-after'), cause: json.cause, waited_ms: waited, ledgerRows: [n, n], retrySameKey: again.status });
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('retry-after'), '1');
  assert.equal(json.retryable, true);
  assert.equal(again.status, 200);
  assert.equal(await ledgerCount(), n + 1);
});

test('TC-E2-24 item 12: stock_ledger is append-only (UPDATE and DELETE rejected by triggers)', async (t) => {
  if (!h.db.stats().triggersInstalled) return t.skip('triggers not installed on this MySQL user');
  const id = (await h.db.getOne('SELECT MIN(ledger_id) AS id FROM stock_ledger')).id;
  const upd = await h.db.runQuery('UPDATE stock_ledger SET quantity = quantity + 1 WHERE ledger_id = ?', [id]).then(() => 'allowed', (e) => e.sqlState);
  const del = await h.db.runQuery('DELETE FROM stock_ledger WHERE ledger_id = ?', [id]).then(() => 'allowed', (e) => e.sqlState);
  observe('TC-E2-24', { update: upd, delete: del });
  assert.equal(upd, '45000');
  assert.equal(del, '45000');
});

test('TC-E2-25 item 4 / NFR1: SKU lookup p95 under 300 ms (200 sequential requests)', async () => {
  const skus = (await h.db.getAll('SELECT sku FROM products')).map((r) => r.sku);
  const times = [];
  for (let i = 0; i < 200; i++) {
    const s = performance.now();
    const r = await h.api('GET', `/products/sku/${encodeURIComponent(skus[i % skus.length])}`, undefined, T.manager);
    times.push(performance.now() - s);
    assert.equal(r.status, 200);
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(times.length * 0.95)];
  observe('TC-E2-25', { requests: 200, p50_ms: +times[100].toFixed(1), p95_ms: +p95.toFixed(1), max_ms: +times[199].toFixed(1) });
  assert.ok(p95 < 300, `p95 ${p95} ms`);
});

test('TC-E2-26 FR8 constraint: the database refuses reserved > on hand; dispatching a fully reserved bin still works', async () => {
  const pid = ids.rice;
  const bin = ids.binRice;
  const before = await h.db.getOne('SELECT available_qty, reserved_qty FROM stock_balance WHERE product_id = ? AND bin_id = ?', [pid, bin]);
  const attempt = async (sql, params) => { try { await h.db.runQuery(sql, params); return 'accepted'; } catch (e) { return e.sqlMessage; } };
  const overReserve = await attempt('UPDATE stock_balance SET reserved_qty = available_qty + 1 WHERE product_id = ? AND bin_id = ?', [pid, bin]);
  const afterAttempt = await h.db.getOne('SELECT available_qty, reserved_qty FROM stock_balance WHERE product_id = ? AND bin_id = ?', [pid, bin]);

  // Reserve every sellable unit of the product, then ship it: each bin goes from
  // available = reserved to 0 = 0, the tightest case for the constraint.
  const stock = (await h.api('GET', `/stock/availability?product_id=${pid}`, undefined, T.manager)).body;
  const order = (await h.api('POST', '/orders', { customer_ref: 'TC-E2-26', lines: [{ product_id: pid, quantity: stock.sellable_qty }] }, T.manager)).body;
  const allocated = await h.api('POST', `/orders/${order.order_id}/allocate`, undefined, T.manager);
  const full = await h.db.getAll('SELECT bin_id FROM stock_balance WHERE product_id = ? AND available_qty > 0 AND reserved_qty = available_qty', [pid]);
  await h.api('POST', `/orders/${order.order_id}/pick`, undefined, T.warehouse);
  await h.api('POST', `/orders/${order.order_id}/pack`, undefined, T.dispatch);
  const shipped = await h.api('POST', `/orders/${order.order_id}/dispatch`, undefined, T.dispatch);
  const inv = await h.invariants();
  observe('TC-E2-26', { overReserve, allocate: allocated.status, fullyReservedBins: full.length, dispatch: shipped.status, units: shipped.body.units, invariants: inv });
  assert.match(overReserve, /chk_balance_reserved_max/);
  assert.deepEqual(afterAttempt, before);
  assert.ok(full.length >= 1);
  assert.equal(shipped.status, 200, JSON.stringify(shipped.body));
  assert.equal(shipped.body.units, stock.sellable_qty);
  assert.equal(inv.mismatchedBalances + inv.mismatchedBins + inv.mismatchedReservations + inv.negativeOrOverReserved, 0);
});
