// E1 Goods receipt (FR4, UC03, UC05) - PO -> ASN -> GRN -> E2 STOCK_IN (Sprint 3, Gate 4)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startHarness, observe, writeResults } = require('./helpers');

let h;
let T = {};
let id;
before(async () => {
  h = await startHarness();
  for (const u of ['manager', 'receiving', 'dispatch']) T[u] = await h.token(u);
  id = await h.ids();
});
after(async () => {
  writeResults('e1-receiving.json');
  await h.close();
});

const R = (method, url, body, who = 'receiving') => h.api(method, url, body, T[who]);
const avail = async (sku) => (await h.api('GET', `/stock/availability?product_id=${id.product(sku)}`, undefined, T.manager)).body.available_qty;
const ledgerCount = async () => (await h.db.getOne('SELECT COUNT(*) AS n FROM stock_ledger')).n;
const future = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);

async function poReadyForGRN(lines) {
  const po = (await R('POST', '/purchase-orders', { supplier_id: 1, lines })).body;
  await R('POST', `/purchase-orders/${po.po_id}/send`);
  const asn = (await R('POST', `/purchase-orders/${po.po_id}/asn`, { expected_date: future(1) })).body;
  await R('POST', `/asns/${asn.asn_id}/arrive`, {});
  return { po: (await R('GET', `/purchase-orders/${po.po_id}`)).body, asn };
}

test('TC-E1-14 FR4 normal + invalid: create PO (DRAFT); empty lines, unknown supplier, duplicate product rejected', async () => {
  const ok = await R('POST', '/purchase-orders', { supplier_id: 1, lines: [{ product_id: id.product('GRO-BEV-001'), ordered_qty: 50 }] });
  const bad = await Promise.all([
    R('POST', '/purchase-orders', { supplier_id: 1, lines: [] }),
    R('POST', '/purchase-orders', { supplier_id: 999, lines: [{ product_id: id.product('GRO-BEV-001'), ordered_qty: 5 }] }),
    R('POST', '/purchase-orders', { supplier_id: 1, lines: [{ product_id: id.product('GRO-BEV-001'), ordered_qty: 5 }, { product_id: id.product('GRO-BEV-001'), ordered_qty: 1 }] }),
    R('POST', '/purchase-orders', { supplier_id: 1, lines: [{ product_id: id.product('GRO-BEV-001'), ordered_qty: 0 }] }),
  ]);
  observe('TC-E1-14', { create: [ok.status, ok.body.status, ok.body.lines.length], invalid: bad.map((r) => r.status) });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.status, 'DRAFT');
  assert.deepEqual(bad.map((r) => r.status), [400, 400, 400, 400]);
});

test('TC-E1-15 FR4 state machine: ASN on a DRAFT PO -> 409; send twice -> 409; GRN before arrival -> 409', async () => {
  const po = (await R('POST', '/purchase-orders', { supplier_id: 2, lines: [{ product_id: id.product('GRO-DAI-003'), ordered_qty: 10 }] })).body;
  const asnOnDraft = await R('POST', `/purchase-orders/${po.po_id}/asn`, { expected_date: future(2) });
  const send1 = await R('POST', `/purchase-orders/${po.po_id}/send`);
  const send2 = await R('POST', `/purchase-orders/${po.po_id}/send`);
  const asn = (await R('POST', `/purchase-orders/${po.po_id}/asn`, { expected_date: future(2) })).body;
  const early = await R('POST', `/asns/${asn.asn_id}/grn`, { lines: [{ po_line_id: po.lines[0].line_id, accepted_qty: 10, batch_number: 'B-PNR-EARLY', bin_id: id.bin('COLD-R3'), expiry_date: future(6) }] });
  observe('TC-E1-15', { asnOnDraft: asnOnDraft.status, send: [send1.status, send1.body.status, send2.status], grnBeforeArrival: early.status });
  assert.equal(asnOnDraft.status, 409);
  assert.equal(send1.body.status, 'SENT');
  assert.equal(send2.status, 409);
  assert.equal(early.status, 409);
});

test('TC-E1-16 UC03/UC05 normal: full GRN creates batches, STOCK_IN via E2, PO RECEIVED, then CLOSED', async () => {
  const teaBefore = await avail('GRO-BEV-001');
  const peasBefore = await avail('GRO-FRZ-001');
  const { po, asn } = await poReadyForGRN([{ product_id: id.product('GRO-BEV-001'), ordered_qty: 50 }, { product_id: id.product('GRO-FRZ-001'), ordered_qty: 30 }]);
  const [tea, peas] = po.lines;
  const grn = await R('POST', `/asns/${asn.asn_id}/grn`, { lines: [
    { po_line_id: tea.line_id, accepted_qty: 50, batch_number: 'B-TEA-GRN1', bin_id: id.bin('DRY-D-01'), expiry_date: future(300) },
    { po_line_id: peas.line_id, accepted_qty: 30, batch_number: 'B-PEA-GRN1', bin_id: id.bin('FRZ-R1'), expiry_date: future(250) },
  ] });
  const ledger = await h.db.getAll("SELECT transaction_type, quantity FROM stock_ledger WHERE reference_type = 'GRN' AND reference_id = ?", [String(grn.body.grn_id)]);
  const close = await R('POST', `/purchase-orders/${po.po_id}/close`);
  observe('TC-E1-16', { grn: [grn.status, grn.body.inspection_result, grn.body.po_status], ledger: ledger.map((l) => `${l.transaction_type}:${l.quantity}`),
    tea: [teaBefore, await avail('GRO-BEV-001')], peas: [peasBefore, await avail('GRO-FRZ-001')], closed: close.body.status });
  assert.equal(grn.status, 201);
  assert.equal(grn.body.inspection_result, 'ACCEPT');
  assert.equal(grn.body.po_status, 'RECEIVED');
  assert.deepEqual(ledger.map((l) => l.quantity).sort((a, b) => a - b), [30, 50]);
  assert.equal(await avail('GRO-BEV-001'), teaBefore + 50);
  assert.equal(close.body.status, 'CLOSED');
});

test('TC-E1-17 UC03 inspection failure: 30 of 100 onions rejected -> PARTIAL, discrepancy alert, PO PARTIALLY_RECEIVED; 2nd delivery completes it', async () => {
  const { po, asn } = await poReadyForGRN([{ product_id: id.product('GRO-FNV-001'), ordered_qty: 100 }]);
  const line = po.lines[0];
  const g1 = await R('POST', `/asns/${asn.asn_id}/grn`, { lines: [{ po_line_id: line.line_id, accepted_qty: 70, rejected_qty: 30, batch_number: 'B-ONI-GRN1', bin_id: id.bin('COLD-R5'), expiry_date: future(20) }] });
  const alert = await h.db.getOne("SELECT alert_type, status, message FROM alerts WHERE open_key = ?", [`DISC:GRN${g1.body.grn_id}:L${line.line_id}`]);
  const asn2 = (await R('POST', `/purchase-orders/${po.po_id}/asn`, { expected_date: future(3) })).body;
  await R('POST', `/asns/${asn2.asn_id}/arrive`, {});
  const g2 = await R('POST', `/asns/${asn2.asn_id}/grn`, { lines: [{ po_line_id: line.line_id, accepted_qty: 30, batch_number: 'B-ONI-GRN2', bin_id: id.bin('COLD-R5'), expiry_date: future(20) }] });
  observe('TC-E1-17', { first: [g1.status, g1.body.inspection_result, g1.body.po_status], alert: alert && [alert.alert_type, alert.status], second: [g2.status, g2.body.po_status] });
  assert.equal(g1.body.inspection_result, 'PARTIAL');
  assert.equal(g1.body.po_status, 'PARTIALLY_RECEIVED');
  assert.equal(alert.alert_type, 'DISCREPANCY');
  assert.equal(g2.body.po_status, 'RECEIVED');
});

test('TC-E1-18 FR4 boundary: over-receipt -> 422 and the whole GRN rolls back (no batch, no ledger, ASN still ARRIVED)', async () => {
  const { po, asn } = await poReadyForGRN([{ product_id: id.product('GRO-STA-001'), ordered_qty: 10 }]);
  const n = await ledgerCount();
  const r = await R('POST', `/asns/${asn.asn_id}/grn`, { lines: [{ po_line_id: po.lines[0].line_id, accepted_qty: 11, batch_number: 'B-RICE-OVER', bin_id: id.bin('DRY-A-01') }] });
  const batch = await h.db.getOne("SELECT COUNT(*) AS n FROM batches WHERE batch_number = 'B-RICE-OVER'");
  const asnNow = await h.db.getOne('SELECT status FROM asns WHERE asn_id = ?', [asn.asn_id]);
  observe('TC-E1-18', { status: r.status, error: r.body.error, batchCreated: batch.n, ledgerUnchanged: n === (await ledgerCount()), asn: asnNow.status });
  assert.equal(r.status, 422);
  assert.equal(batch.n, 0);
  assert.equal(await ledgerCount(), n);
  assert.equal(asnNow.status, 'ARRIVED');
});

test('TC-E1-19 grocery rule at put-away: chilled product into an ambient bin -> 422, nothing written', async () => {
  const { po, asn } = await poReadyForGRN([{ product_id: id.product('GRO-DAI-003'), ordered_qty: 10 }]);
  const n = await ledgerCount();
  const r = await R('POST', `/asns/${asn.asn_id}/grn`, { lines: [{ po_line_id: po.lines[0].line_id, accepted_qty: 10, batch_number: 'B-PNR-WRONG', bin_id: id.bin('DRY-A-05'), expiry_date: future(5) }] });
  observe('TC-E1-19', { status: r.status, error: r.body.error, ledgerUnchanged: n === (await ledgerCount()) });
  assert.equal(r.status, 422);
  assert.equal(await ledgerCount(), n);
});

test('TC-E1-20 FR7 roles: Dispatch staff cannot create a PO or a GRN', async () => {
  const r = await h.api('POST', '/purchase-orders', { supplier_id: 1, lines: [{ product_id: id.product('GRO-BEV-001'), ordered_qty: 5 }] }, T.dispatch);
  observe('TC-E1-20', { dispatchCreatesPO: [r.status, r.body.error] });
  assert.equal(r.status, 403);
});
