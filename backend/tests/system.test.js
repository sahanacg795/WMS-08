// System / integration tests on the integrated build: all four engines (Sprint 3, Gate 4)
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
  writeResults('system.json');
  await h.close();
});

const future = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const call = async (step, who, method, url, body) => {
  const corr = `SYS01-${step}`.padEnd(8, '0');
  const r = await h.api(method, url, body, T[who], undefined, { 'X-Correlation-Id': corr });
  return { ...r, corr };
};

test('TC-SYS-01 end-to-end UC03->UC10: PO, ASN, GRN, order, priority allocate, pick, pack, dispatch, return', async () => {
  const pid = id.product('GRO-PKF-002'); // instant noodles: 38 in DRY-E-02
  const steps = [];
  const s = async (step, who, method, url, body) => { const r = await call(step, who, method, url, body); steps.push([step, who, r.status, r.corr]); return r; };
  const po = (await s('po-create', 'receiving', 'POST', '/purchase-orders', { supplier_id: 3, lines: [{ product_id: pid, ordered_qty: 60 }] })).body;
  await s('po-send', 'receiving', 'POST', `/purchase-orders/${po.po_id}/send`);
  const asn = (await s('asn', 'receiving', 'POST', `/purchase-orders/${po.po_id}/asn`, { expected_date: future(1) })).body;
  await s('arrive', 'receiving', 'POST', `/asns/${asn.asn_id}/arrive`, {});
  const grn = (await s('grn', 'receiving', 'POST', `/asns/${asn.asn_id}/grn`, { lines: [{ po_line_id: po.lines[0].line_id, accepted_qty: 60, batch_number: 'B-NDL-SYS1', bin_id: id.bin('DRY-E-02'), expiry_date: future(400) }] })).body;
  const ord = (await s('order', 'order', 'POST', '/orders', { customer_ref: 'KIRANA-DHARWAD-7', priority: 5, lines: [{ product_id: pid, quantity: 70 }] })).body;
  const alloc = (await s('allocate', 'order', 'POST', '/orders/process-next')).body;
  await s('pick', 'warehouse', 'POST', `/orders/${ord.order_id}/pick`);
  await s('pack', 'dispatch', 'POST', `/orders/${ord.order_id}/pack`);
  const disp = (await s('dispatch', 'dispatch', 'POST', `/orders/${ord.order_id}/dispatch`)).body;
  const ret = (await s('return', 'order', 'POST', `/orders/${ord.order_id}/returns`, { line_id: ord.lines[0].line_id, quantity: 2, reason: 'carton crushed, contents fine', disposition: 'RESTOCK' })).body;

  const final = (await h.api('GET', `/orders/${ord.order_id}`, undefined, T.order)).body;
  const bal = (await h.api('GET', `/stock/availability?product_id=${pid}`, undefined, T.manager)).body;
  const ledger = await h.db.getAll('SELECT transaction_type, quantity, reference_type FROM stock_ledger WHERE product_id = ? ORDER BY ledger_id', [pid]);
  const trail = await h.db.getAll("SELECT correlation_id, engine, entity_type, action FROM audit_log WHERE correlation_id LIKE 'SYS01-%' ORDER BY log_id");
  const byStep = {};
  for (const t of trail) (byStep[t.correlation_id] ||= []).push(`${t.engine}:${t.entity_type}:${t.action}`);
  const inv = await h.invariants();
  observe('TC-SYS-01', { steps, allocatedFEFO: alloc.picks.map((p) => `${p.batch_number}:${p.pick_qty}`), dispatch: [disp.status, disp.units],
    return: [ret.disposition, ret.order_status], finalOrder: [final.status, final.lines[0].fulfilled_qty, final.lines[0].returned_qty],
    finalStock: bal.available_qty, ledger: ledger.map((l) => `${l.transaction_type}:${l.quantity}:${l.reference_type}`), auditByStep: byStep, invariants: inv });
  assert.ok(steps.every(([, , st]) => st === 200 || st === 201), JSON.stringify(steps));
  assert.equal(grn.inspection_result, 'ACCEPT');
  assert.equal(alloc.order_id, ord.order_id);
  assert.deepEqual(alloc.picks.map((p) => [p.batch_number, p.pick_qty]), [['B-NDL-1012', 38], ['B-NDL-SYS1', 32]]); // FEFO: older expiry first
  assert.equal(disp.units, 70);
  assert.equal(final.status, 'RETURNED');
  assert.equal(bal.available_qty, 38 + 60 - 70 + 2);
  assert.deepEqual(ledger.map((l) => l.transaction_type), ['STOCK_IN', 'STOCK_IN', 'STOCK_OUT', 'STOCK_OUT', 'RETURN']);
  assert.ok(byStep['SYS01-grn'].includes('E2:STOCK_LEDGER:STOCK_IN') && byStep['SYS01-grn'].includes('E1:GRN:CREATED'));
  assert.ok(byStep['SYS01-dispatch'].includes('E2:STOCK_LEDGER:STOCK_OUT') && byStep['SYS01-dispatch'].includes('E3:DISPATCH_NOTE:CREATED'));
  assert.equal(inv.mismatchedBalances + inv.mismatchedBins + inv.mismatchedReservations + inv.negativeOrOverReserved, 0);
});

test('TC-SYS-02 NFR2 mixed concurrent load on one product: 40 parallel E2/E3 operations keep every invariant', async () => {
  const pid = id.product('GRO-OIL-002'); // sunflower oil: 420 in DRY-C-02
  const bin = id.bin('DRY-C-02');
  const batch = id.batch('B-SFO-1018');
  const orders = [];
  for (let i = 0; i < 10; i++) orders.push((await h.api('POST', '/orders', { customer_ref: `LOAD-${i}`, lines: [{ product_id: pid, quantity: 30 }] }, T.order)).body.order_id);
  const ops = [];
  for (let i = 0; i < 10; i++) ops.push(h.api('POST', `/orders/${orders[i]}/allocate`, undefined, T.order));
  for (let i = 0; i < 15; i++) ops.push(h.api('POST', '/transactions', { type: 'STOCK_OUT', product_id: pid, bin_id: bin, batch_id: batch, quantity: 10, idempotency_key: `load-out-${i}` }, T.dispatch));
  for (let i = 0; i < 10; i++) ops.push(h.api('POST', '/transactions', { type: 'STOCK_IN', product_id: pid, bin_id: bin, batch_id: batch, quantity: 5, idempotency_key: `load-in-${i}` }, T.receiving));
  for (let i = 0; i < 5; i++) ops.push(h.api('POST', '/transactions', { type: 'STOCK_IN', product_id: pid, bin_id: bin, batch_id: batch, quantity: 5, idempotency_key: 'load-in-0' }, T.receiving)); // replays
  const res = await Promise.all(ops);
  const codes = {};
  for (const r of res) codes[r.status] = (codes[r.status] || 0) + 1;
  const a = (await h.api('GET', `/stock/availability?product_id=${pid}`, undefined, T.manager)).body;
  const inv = await h.invariants();
  observe('TC-SYS-02', { operations: res.length, statusCounts: codes, finalAvailable: a.available_qty, finalReserved: a.reserved_qty, invariants: inv });
  assert.equal(codes[500] || 0, 0);
  assert.equal(codes[409], 5); // the 5 replays
  assert.ok(a.reserved_qty <= a.available_qty);
  assert.equal(inv.mismatchedBalances + inv.mismatchedBins + inv.mismatchedReservations + inv.negativeOrOverReserved, 0);
  for (const oid of orders) await h.api('POST', `/orders/${oid}/cancel`, undefined, T.order);
});

test('TC-SYS-03 FR8/UC09 double-click: the same order dispatched twice at once -> one dispatch note, one set of ledger rows', async () => {
  const pid = id.product('GRO-PKF-001');
  const o = (await h.api('POST', '/orders', { customer_ref: 'DOUBLE-CLICK', lines: [{ product_id: pid, quantity: 6 }] }, T.order)).body;
  await h.api('POST', `/orders/${o.order_id}/allocate`, undefined, T.order);
  await h.api('POST', `/orders/${o.order_id}/pick`, undefined, T.warehouse);
  await h.api('POST', `/orders/${o.order_id}/pack`, undefined, T.dispatch);
  const res = await Promise.all([1, 2].map(() => h.api('POST', `/orders/${o.order_id}/dispatch`, undefined, T.dispatch)));
  const notes = (await h.db.getOne('SELECT COUNT(*) AS n FROM dispatch_notes WHERE order_id = ?', [o.order_id])).n;
  const rows = (await h.db.getOne("SELECT COUNT(*) AS n FROM stock_ledger WHERE reference_type = 'DISPATCH' AND reference_id = ?", [String(o.order_id)])).n;
  observe('TC-SYS-03', { codes: res.map((r) => r.status).sort(), dispatchNotes: notes, ledgerRows: rows });
  assert.deepEqual(res.map((r) => r.status).sort(), [200, 400]);
  assert.equal(notes, 1);
  assert.equal(rows, 1);
});

test('TC-SYS-04 E3 priority queue with two workers at once: SKIP LOCKED gives each a different order', async () => {
  const pid = id.product('GRO-STA-002');
  const a = (await h.api('POST', '/orders', { customer_ref: 'WORKER-A', priority: 5, lines: [{ product_id: pid, quantity: 1 }] }, T.order)).body;
  const b = (await h.api('POST', '/orders', { customer_ref: 'WORKER-B', priority: 4, lines: [{ product_id: pid, quantity: 1 }] }, T.order)).body;
  const res = await Promise.all([1, 2].map(() => h.api('POST', '/orders/process-next', undefined, T.warehouse)));
  const got = res.map((r) => r.body.customer_ref).sort();
  observe('TC-SYS-04', { codes: res.map((r) => r.status), orders: got });
  assert.deepEqual(got, ['WORKER-A', 'WORKER-B']);
  for (const o of [a, b]) await h.api('POST', `/orders/${o.order_id}/cancel`, undefined, T.order);
});

test('TC-SYS-05 FR8 race regression: allocation vs manual stock-outs on the same batch never leave reserved > on hand', async () => {
  const rounds = [];
  for (let round = 0; round < 8; round++) {
    // fresh product with exactly 30 units in one batch
    const sku = `RACE-${round}`;
    const p = (await h.api('POST', '/products', { sku, name: `Race item ${round}`, unit: 'pcs', reorder_level: 1, storage_type: 'AMBIENT' }, T.manager)).body;
    const bin = id.bin('DRY-A-05');
    const b = (await h.api('POST', '/batches', { product_id: p.id, batch_number: `B-${sku}`, bin_id: bin }, T.manager)).body;
    await h.api('POST', '/transactions', { type: 'STOCK_IN', product_id: p.id, bin_id: bin, batch_id: b.batch_id, quantity: 30, idempotency_key: `race-in-${round}` }, T.receiving);
    const o = (await h.api('POST', '/orders', { customer_ref: `RACE-${round}`, lines: [{ product_id: p.id, quantity: 30 }] }, T.order)).body;
    const ops = [h.api('POST', `/orders/${o.order_id}/allocate`, undefined, T.order)];
    for (let i = 0; i < 6; i++) ops.push(h.api('POST', '/transactions', { type: 'STOCK_OUT', product_id: p.id, bin_id: bin, batch_id: b.batch_id, quantity: 3, idempotency_key: `race-out-${round}-${i}` }, T.dispatch));
    const res = await Promise.all(ops);
    const bal = await h.db.getOne('SELECT available_qty, reserved_qty FROM stock_balance WHERE product_id = ? AND bin_id = ?', [p.id, bin]);
    rounds.push({ allocated: res[0].body.lines[0].allocated_qty, stockOuts200: res.slice(1).filter((r) => r.status === 200).length, available: bal.available_qty, reserved: bal.reserved_qty });
    await h.api('POST', `/orders/${o.order_id}/cancel`, undefined, T.order);
  }
  const bad = rounds.filter((r) => r.reserved > r.available || r.allocated + r.stockOuts200 * 3 > 30);
  observe('TC-SYS-05', { rounds, violations: bad.length });
  assert.equal(bad.length, 0, JSON.stringify(bad));
});
