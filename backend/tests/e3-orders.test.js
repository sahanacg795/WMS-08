// E3 Order & Dispatch Management Engine - engine-level tests (Sprint 3, Gate 4)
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
  writeResults('e3-orders.json');
  await h.close();
});

let seq = 0;
const order = (lines, priority = 3, ref) => h.api('POST', '/orders', { customer_ref: ref || `CUST-${++seq}`, priority, lines }, T.order);
const act = (oid, step, who, body) => h.api('POST', `/orders/${oid}/${step}`, body, T[who]);
const avail = async (sku) => (await h.api('GET', `/stock/availability?product_id=${id.product(sku)}`, undefined, T.manager)).body;
const ledgerCount = async () => (await h.db.getOne('SELECT COUNT(*) AS n FROM stock_ledger')).n;
async function shipFully(oid) {
  const p = await act(oid, 'pick', 'warehouse');
  const k = await act(oid, 'pack', 'dispatch');
  const d = await act(oid, 'dispatch', 'dispatch');
  return { p, k, d };
}

test('TC-E3-01 UC07 normal: create order -> 201 CREATED with zero fulfilled/backordered', async () => {
  const r = await order([{ product_id: id.product('GRO-STA-001'), quantity: 5 }], 4, 'SHOP-HUBLI-01');
  observe('TC-E3-01', { status: r.status, order_status: r.body.status, lines: r.body.lines.map((l) => [l.sku, l.requested_qty, l.fulfilled_qty, l.backordered_qty]) });
  assert.equal(r.status, 201);
  assert.equal(r.body.status, 'CREATED');
  assert.deepEqual(r.body.lines.map((l) => [l.fulfilled_qty, l.backordered_qty]), [[0, 0]]);
});

test('TC-E3-02 UC07 invalid: empty lines, zero qty, unknown product, bad priority, duplicate product', async () => {
  const rice = id.product('GRO-STA-001');
  const res = await Promise.all([
    order([]), order([{ product_id: rice, quantity: 0 }]), order([{ product_id: 9999, quantity: 1 }]),
    order([{ product_id: rice, quantity: 1 }], 9), order([{ product_id: rice, quantity: 1 }, { product_id: rice, quantity: 2 }]),
  ]);
  observe('TC-E3-02', { codes: res.map((r) => r.status), messages: res.map((r) => r.body.error) });
  assert.deepEqual(res.map((r) => r.status), [400, 400, 400, 400, 400]);
});

test('TC-E3-03 algorithm: priority queue serves priority DESC, then oldest first', async () => {
  const tea = id.product('GRO-BEV-001');
  const created = [];
  for (const [p, ref] of [[2, 'Q-LOW'], [5, 'Q-URGENT-A'], [5, 'Q-URGENT-B'], [1, 'Q-LOWEST']]) {
    created.push((await order([{ product_id: tea, quantity: 1 }], p, ref)).body.order_id);
  }
  const q = (await h.api('GET', '/orders/queue', undefined, T.order)).body.filter((o) => o.customer_ref.startsWith('Q-')).map((o) => o.customer_ref);
  const next = await h.api('POST', '/orders/process-next', undefined, T.order);
  observe('TC-E3-03', { queue: q, processedNext: [next.body.customer_ref, next.body.status] });
  assert.deepEqual(q, ['Q-URGENT-A', 'Q-URGENT-B', 'Q-LOW', 'Q-LOWEST']);
  assert.equal(next.body.customer_ref, 'Q-URGENT-A');
  // clean up the queue for later tests
  for (const oid of created) await act(oid, 'cancel', 'order');
});

let milkOrder;
test('TC-E3-04 FR6/UC08 allocation: FEFO pick list across batches, stock reserved not removed', async () => {
  const before = await avail('GRO-DAI-001');
  const o = (await order([{ product_id: id.product('GRO-DAI-001'), quantity: 350 }], 4, 'MILK-350')).body;
  const a = await act(o.order_id, 'allocate', 'order');
  const after = await avail('GRO-DAI-001');
  milkOrder = o.order_id;
  observe('TC-E3-04', { status: a.body.status, picks: a.body.picks.map((p) => `${p.batch_number}:${p.pick_qty}`),
    available: [before.available_qty, after.available_qty], reserved: [before.reserved_qty, after.reserved_qty], sellable: [before.sellable_qty, after.sellable_qty] });
  assert.equal(a.body.status, 'PICKING');
  assert.deepEqual(a.body.picks.map((p) => [p.batch_number, p.pick_qty]), [['B-MLK-1116A', 300], ['B-MLK-1117B', 50]]);
  assert.equal(after.available_qty, before.available_qty); // physically still there
  assert.equal(after.reserved_qty, before.reserved_qty + 350);
  assert.equal(after.sellable_qty, before.sellable_qty - 350);
});

let eggOrder;
test('TC-E3-05 UC07 partial and full backorder: 20 eggs with 12 in stock; moong with none', async () => {
  const e = (await order([{ product_id: id.product('GRO-DAI-004'), quantity: 20 }], 3, 'EGGS-20')).body;
  const ea = await act(e.order_id, 'allocate', 'order');
  const m = (await order([{ product_id: id.product('GRO-PUL-002'), quantity: 5 }], 3, 'MOONG-5')).body;
  const ma = await act(m.order_id, 'allocate', 'order');
  eggOrder = e.order_id;
  observe('TC-E3-05', { eggs: [ea.body.status, ea.body.lines[0].allocated_qty, ea.body.lines[0].backordered_qty],
    moong: [ma.body.status, ma.body.picks.length, ma.body.lines[0].backordered_qty] });
  assert.equal(ea.body.status, 'PARTIALLY_FULFILLED');
  assert.equal(ea.body.lines[0].allocated_qty, 12);
  assert.equal(ea.body.lines[0].backordered_qty, 8);
  assert.equal(ma.body.status, 'BACKORDERED');
  assert.equal(ma.body.picks.length, 0);
  await act(m.order_id, 'cancel', 'order');
});

test('TC-E3-06 FR8 integration: E2 refuses a manual stock-out of stock reserved for an order', async () => {
  const n = await ledgerCount();
  const r = await h.api('POST', '/transactions', { type: 'STOCK_OUT', product_id: id.product('GRO-DAI-004'), bin_id: id.bin('COLD-R4'),
    batch_id: id.batch('B-EGG-1113'), quantity: 1, idempotency_key: 'resv-guard-1' }, T.dispatch);
  observe('TC-E3-06', { status: r.status, error: r.body.error, ledgerUnchanged: n === (await ledgerCount()) });
  assert.equal(r.status, 422);
  assert.match(r.body.error, /reserved/);
});

test('TC-E3-07 FR8/NFR2 concurrency: 5 simultaneous allocations of 10 paneer with 40 in stock -> exactly 40 reserved', async () => {
  const paneer = id.product('GRO-DAI-003');
  const os = [];
  for (let i = 0; i < 5; i++) os.push((await order([{ product_id: paneer, quantity: 10 }], 3, `PANEER-${i}`)).body.order_id);
  const res = await Promise.all(os.map((oid) => act(oid, 'allocate', 'order')));
  const allocated = res.map((r) => r.body.lines[0].allocated_qty);
  const statuses = res.map((r) => r.body.status).sort();
  const a = await avail('GRO-DAI-003');
  observe('TC-E3-07', { codes: res.map((r) => r.status), allocated, statuses, reserved: a.reserved_qty, available: a.available_qty });
  assert.deepEqual(res.map((r) => r.status), [200, 200, 200, 200, 200]);
  assert.equal(allocated.reduce((s, x) => s + x, 0), 40);
  assert.deepEqual(statuses, ['BACKORDERED', 'PICKING', 'PICKING', 'PICKING', 'PICKING']);
  assert.equal(a.reserved_qty, 40);
  for (const oid of os) await act(oid, 'cancel', 'order');
});

test('TC-E3-08 UC08/UC09 normal: pick -> pack -> dispatch writes STOCK_OUT ledger rows and releases the reservation', async () => {
  const before = await avail('GRO-DAI-001');
  const { p, k, d } = await shipFully(milkOrder);
  const after = await avail('GRO-DAI-001');
  const rows = await h.db.getAll("SELECT transaction_type, quantity, reference_type, reference_id FROM stock_ledger WHERE reference_type = 'DISPATCH' AND reference_id = ?", [String(milkOrder)]);
  observe('TC-E3-08', { pick: p.body.status, pack: k.body.status, dispatch: [d.status, d.body.status, d.body.units, d.body.ledger_ids.length],
    ledger: rows.map((r) => `${r.transaction_type}:${r.quantity}`), available: [before.available_qty, after.available_qty], reserved: [before.reserved_qty, after.reserved_qty] });
  assert.equal(k.body.status, 'PACKED');
  assert.equal(d.status, 200);
  assert.equal(d.body.status, 'DISPATCHED');
  assert.deepEqual(rows.map((r) => r.quantity).sort((a, b) => a - b), [-300, -50]);
  assert.equal(after.available_qty, before.available_qty - 350);
  assert.equal(after.reserved_qty, before.reserved_qty - 350);
});

test('TC-E3-09 UC09 failure: dispatch of a non-packed order -> 400; second dispatch of a shipped order -> 400, no extra ledger rows', async () => {
  const o = (await order([{ product_id: id.product('GRO-STA-002'), quantity: 2 }], 3, 'NOT-PACKED')).body;
  const early = await act(o.order_id, 'dispatch', 'dispatch');
  const n = await ledgerCount();
  const again = await act(milkOrder, 'dispatch', 'dispatch');
  observe('TC-E3-09', { notPacked: [early.status, early.body.error], secondDispatch: [again.status, again.body.error], ledgerUnchanged: n === (await ledgerCount()) });
  assert.equal(early.status, 400);
  assert.equal(again.status, 400);
  assert.equal(await ledgerCount(), n);
  await act(o.order_id, 'cancel', 'order');
});

test('TC-E3-10 UC08 short pick: picking 6 of 10 backorders 4 and releases their reservation', async () => {
  const o = (await order([{ product_id: id.product('GRO-BEV-002'), quantity: 10 }], 3, 'COFFEE-10')).body;
  const a = (await act(o.order_id, 'allocate', 'order')).body;
  const before = await avail('GRO-BEV-002');
  const p = await act(o.order_id, 'pick', 'warehouse', { picks: [{ pick_id: a.picks[0].pick_id, picked_qty: 6 }] });
  const after = await avail('GRO-BEV-002');
  observe('TC-E3-10', { status: p.body.status, line: [p.body.lines[0].allocated_qty, p.body.lines[0].backordered_qty], reserved: [before.reserved_qty, after.reserved_qty] });
  assert.equal(p.body.status, 'PARTIALLY_FULFILLED');
  assert.deepEqual([p.body.lines[0].allocated_qty, p.body.lines[0].backordered_qty], [6, 4]);
  assert.equal(after.reserved_qty, before.reserved_qty - 4);
  await act(o.order_id, 'cancel', 'order');
});

test('TC-E3-11 UC07 backorder cycle: ship 12 eggs, restock, re-allocate and ship the remaining 8', async () => {
  const first = await shipFully(eggOrder);
  await h.api('POST', '/transactions', { type: 'STOCK_IN', product_id: id.product('GRO-DAI-004'), bin_id: id.bin('COLD-R4'),
    batch_id: id.batch('B-EGG-1113'), quantity: 20, reference_type: 'GRN', idempotency_key: 'eggs-restock-1' }, T.receiving);
  const re = await act(eggOrder, 'allocate', 'order');
  const second = await shipFully(eggOrder);
  const final = (await h.api('GET', `/orders/${eggOrder}`, undefined, T.order)).body;
  observe('TC-E3-11', { afterFirstDispatch: [first.d.body.status, first.d.body.units, first.d.body.backordered_units], reallocate: re.body.status,
    final: [final.status, final.lines[0].fulfilled_qty, final.lines[0].backordered_qty, final.dispatch_notes.length] });
  assert.equal(first.d.body.status, 'BACKORDERED');
  assert.equal(first.d.body.units, 12);
  assert.equal(re.body.status, 'PICKING');
  assert.equal(final.status, 'DISPATCHED');
  assert.equal(final.lines[0].fulfilled_qty, 20);
  assert.equal(final.dispatch_notes.length, 2);
});

test('TC-E3-12 UC10 returns: restock writes a RETURN ledger row; scrap does not; over-return -> 422', async () => {
  const o = (await h.api('GET', `/orders/${milkOrder}`, undefined, T.order)).body;
  const line = o.lines[0].line_id;
  const before = await avail('GRO-DAI-001');
  const restock = await h.api('POST', `/orders/${milkOrder}/returns`, { line_id: line, quantity: 5, reason: 'customer over-ordered', disposition: 'RESTOCK' }, T.order);
  const scrap = await h.api('POST', `/orders/${milkOrder}/returns`, { line_id: line, quantity: 3, reason: 'pouches leaking', disposition: 'SCRAP' }, T.order);
  const tooMany = await h.api('POST', `/orders/${milkOrder}/returns`, { line_id: line, quantity: 999, reason: 'test', disposition: 'RESTOCK' }, T.order);
  const after = await avail('GRO-DAI-001');
  const final = (await h.api('GET', `/orders/${milkOrder}`, undefined, T.order)).body;
  observe('TC-E3-12', { restock: [restock.status, restock.body.ledger_id !== null, restock.body.order_status], scrap: [scrap.status, scrap.body.ledger_id],
    overReturn: [tooMany.status, tooMany.body.error], available: [before.available_qty, after.available_qty], returned_qty: final.lines[0].returned_qty });
  assert.equal(restock.status, 201);
  assert.ok(restock.body.ledger_id);
  assert.equal(restock.body.order_status, 'RETURNED');
  assert.equal(scrap.body.ledger_id, null);
  assert.equal(tooMany.status, 422);
  assert.equal(after.available_qty, before.available_qty + 5);
  assert.equal(final.lines[0].returned_qty, 8);
});

test('TC-E3-13 FR7 roles: Order staff cannot dispatch, Dispatch staff cannot create orders, Warehouse can pick', async () => {
  const o = (await order([{ product_id: id.product('GRO-STA-002'), quantity: 1 }], 3, 'ROLES')).body;
  await act(o.order_id, 'allocate', 'order');
  const orderDispatch = await act(o.order_id, 'dispatch', 'order');
  const dispatchCreate = await h.api('POST', '/orders', { customer_ref: 'X', lines: [{ product_id: id.product('GRO-STA-002'), quantity: 1 }] }, T.dispatch);
  const warehousePick = await act(o.order_id, 'pick', 'warehouse');
  observe('TC-E3-13', { orderStaffDispatch: orderDispatch.status, dispatchStaffCreate: dispatchCreate.status, warehousePick: warehousePick.status });
  assert.equal(orderDispatch.status, 403);
  assert.equal(dispatchCreate.status, 403);
  assert.equal(warehousePick.status, 200);
  await act(o.order_id, 'cancel', 'order');
});

test('TC-E3-14 cancel releases reservations; a dispatched order cannot be cancelled', async () => {
  const before = await avail('GRO-BEV-001');
  const o = (await order([{ product_id: id.product('GRO-BEV-001'), quantity: 20 }], 3, 'CANCEL-ME')).body;
  await act(o.order_id, 'allocate', 'order');
  const mid = await avail('GRO-BEV-001');
  const c = await act(o.order_id, 'cancel', 'order');
  const after = await avail('GRO-BEV-001');
  const shipped = await act(eggOrder, 'cancel', 'order');
  observe('TC-E3-14', { cancel: [c.status, c.body.status], reserved: [before.reserved_qty, mid.reserved_qty, after.reserved_qty], cancelDispatched: shipped.status });
  assert.equal(c.body.status, 'CANCELLED');
  assert.equal(mid.reserved_qty, before.reserved_qty + 20);
  assert.equal(after.reserved_qty, before.reserved_qty);
  assert.equal(shipped.status, 409);
});

test('TC-E3-15 error propagation: E2 rejects an expired batch at dispatch -> 422, order stays PACKED, nothing written', async () => {
  const o = (await order([{ product_id: id.product('GRO-FNV-003'), quantity: 10 }], 3, 'BANANA-10')).body;
  await act(o.order_id, 'allocate', 'order');
  await act(o.order_id, 'pick', 'warehouse');
  await act(o.order_id, 'pack', 'dispatch');
  const batch = id.batch('B-BAN-1116');
  const orig = (await h.db.getOne('SELECT expiry_date FROM batches WHERE batch_id = ?', [batch])).expiry_date;
  await h.db.runQuery('UPDATE batches SET expiry_date = DATE_SUB(CURDATE(), INTERVAL 1 DAY) WHERE batch_id = ?', [batch]); // time passes: batch expires while packed
  const n = await ledgerCount();
  const d = await act(o.order_id, 'dispatch', 'dispatch');
  const after = (await h.api('GET', `/orders/${o.order_id}`, undefined, T.order)).body;
  await h.db.runQuery('UPDATE batches SET expiry_date = ? WHERE batch_id = ?', [orig, batch]);
  observe('TC-E3-15', { dispatch: [d.status, d.body.error, d.body.correlation_id ? 'has correlation_id' : 'none'], orderStatus: after.status,
    picks: after.picks.map((p) => p.status), ledgerUnchanged: n === (await ledgerCount()) });
  assert.equal(d.status, 422);
  assert.match(d.body.error, /expired/);
  assert.equal(after.status, 'PACKED');
  assert.deepEqual(after.picks.map((p) => p.status), ['PICKED']);
  assert.equal(await ledgerCount(), n);
  await act(o.order_id, 'cancel', 'order');
});

test('TC-E3-16 NFR2 invariant after all E3 tests: ledger = balances = bin fill; reservations = open picks', async () => {
  const inv = await h.invariants();
  observe('TC-E3-16', inv);
  assert.equal(inv.mismatchedBalances, 0);
  assert.equal(inv.mismatchedBins, 0);
  assert.equal(inv.mismatchedReservations, 0);
  assert.equal(inv.negativeOrOverReserved, 0);
});
