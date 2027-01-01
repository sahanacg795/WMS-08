// E1 Inventory Management Engine - engine-level tests (Sprint 2, Gate 3)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startHarness, observe, writeResults } = require('./helpers');

let h;
let mgr; // manager token
before(async () => {
  h = await startHarness();
  mgr = await h.token('manager');
});
after(async () => {
  writeResults('e1-inventory.json');
  await h.close();
});

const bySku = async (sku) => (await h.api('GET', `/products?sku=${sku}`, undefined, mgr)).body;

test('TC-E1-01 FR1 normal: create product master data (no stock)', async () => {
  const r = await h.api('POST', '/products', {
    sku: 'gro-dai-010', name: 'Butter 100 g', unit: 'pack', price: 58, reorder_level: 20,
    storage_type: 'CHILLED', is_perishable: true, category_id: 4,
  }, mgr);
  observe('TC-E1-01', { input: 'POST /api/products sku=gro-dai-010', status: r.status, sku: r.body.sku, quantity: r.body.quantity });
  assert.equal(r.status, 201);
  assert.equal(r.body.sku, 'GRO-DAI-010');      // normalised
  assert.equal(r.body.quantity, 0);              // new products start with no stock
});

test('TC-E1-02 FR1 boundary/invalid: bad SKU format and zero reorder level rejected', async () => {
  const badSku = await h.api('POST', '/products', { sku: 'X!', name: 'Bad', unit: 'kg', reorder_level: 5 }, mgr);
  const zeroReorder = await h.api('POST', '/products', { sku: 'GRO-TST-001', name: 'Test', unit: 'kg', reorder_level: 0 }, mgr);
  const badUnit = await h.api('POST', '/products', { sku: 'GRO-TST-002', name: 'Test', unit: 'bucket', reorder_level: 5 }, mgr);
  observe('TC-E1-02', { badSku: [badSku.status, badSku.body.error], zeroReorder: [zeroReorder.status, zeroReorder.body.error], badUnit: badUnit.status });
  assert.equal(badSku.status, 400);
  assert.equal(zeroReorder.status, 400);
  assert.equal(badUnit.status, 400);
});

test('TC-E1-03 FR1/FR2 failure: stock quantity cannot be edited on a product (ledger-first)', async () => {
  const rice = await bySku('GRO-STA-001');
  const r = await h.api('PUT', `/products/${rice.id}`, { quantity: 9999 }, mgr);
  const after = await bySku('GRO-STA-001');
  observe('TC-E1-03', { input: `PUT /api/products/${rice.id} {quantity: 9999}`, status: r.status, error: r.body.error, quantityBefore: rice.quantity, quantityAfter: after.quantity });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /transactions/);
  assert.equal(after.quantity, rice.quantity);
});

test('TC-E1-04 FR1 failure: duplicate SKU rejected', async () => {
  const r = await h.api('POST', '/products', { sku: 'GRO-STA-001', name: 'Dup', unit: 'bag', reorder_level: 5 }, mgr);
  observe('TC-E1-04', { status: r.status, error: r.body.error });
  assert.equal(r.status, 409);
});

test('TC-E1-05 FR1/NFR1 hash-map SKU lookup: case-insensitive hit, miss, and index kept in step on rename', async () => {
  const hit = await h.api('GET', '/products?sku=gro-sta-001', undefined, mgr);
  const miss = await h.api('GET', '/products?sku=NOPE-999', undefined, mgr);
  const butter = await bySku('GRO-DAI-010');
  await h.api('PUT', `/products/${butter.id}`, { sku: 'GRO-DAI-011' }, mgr);
  const oldSku = await h.api('GET', '/products/sku/GRO-DAI-010', undefined, mgr);
  const newSku = await h.api('GET', '/products/sku/GRO-DAI-011', undefined, mgr);
  observe('TC-E1-05', { hit: [hit.status, hit.body.name], miss: miss.status, afterRename: { old: oldSku.status, new: newSku.status } });
  assert.equal(hit.status, 200);
  assert.equal(hit.body.name, 'Sona Masoori Rice');
  assert.equal(miss.status, 404);
  assert.equal(oldSku.status, 404);
  assert.equal(newSku.status, 200);
});

test('TC-E1-06 FR5 availability: balance and batches in FEFO order', async () => {
  const milk = await bySku('GRO-DAI-001');
  const r = await h.api('GET', `/stock/availability?product_id=${milk.id}`, undefined, mgr);
  observe('TC-E1-06', { input: `GET /api/stock/availability?product_id=${milk.id}`, available_qty: r.body.available_qty, batches: r.body.batches.map((b) => `${b.batch_number}:${b.qty}`) });
  assert.equal(r.status, 200);
  assert.equal(r.body.available_qty, 700);
  assert.deepEqual(r.body.batches.map((b) => b.batch_number), ['B-MLK-1116A', 'B-MLK-1117B']);
});

test('TC-E1-07 FR4 FEFO allocation spans batches, earliest expiry first', async () => {
  const milk = await bySku('GRO-DAI-001');
  const r = await h.api('GET', `/stock/fefo?product_id=${milk.id}&quantity=350`, undefined, mgr);
  observe('TC-E1-07', { input: 'FEFO 350 x Toned Milk', picks: r.body.picks.map((p) => `${p.batch_number}:${p.qty}`), shortfall: r.body.shortfall });
  assert.deepEqual(r.body.picks.map((p) => [p.batch_number, p.qty]), [['B-MLK-1116A', 300], ['B-MLK-1117B', 50]]);
  assert.equal(r.body.shortfall, 0);
});

test('TC-E1-08 FR4 edge case: FEFO never allocates an expired batch', async () => {
  const curd = await bySku('GRO-DAI-002');
  const r = await h.api('GET', `/stock/fefo?product_id=${curd.id}&quantity=100`, undefined, mgr);
  observe('TC-E1-08', { input: 'FEFO 100 x Curd (150 expired + 80 fresh)', picks: r.body.picks.map((p) => `${p.batch_number}:${p.qty}`), shortfall: r.body.shortfall, skipped: r.body.skipped_expired.map((b) => b.batch_number) });
  assert.deepEqual(r.body.picks.map((p) => [p.batch_number, p.qty]), [['B-CRD-1118', 80]]);
  assert.equal(r.body.shortfall, 20);
  assert.deepEqual(r.body.skipped_expired.map((b) => b.batch_number), ['B-CRD-1115']);
});

test('TC-E1-09 FR3 bins: create, capacity below fill rejected, bin with history not deletable', async () => {
  const created = await h.api('POST', '/bins', { location_code: 'cold-r9', zone_name: 'Cold Room - Rack 9', storage_type: 'CHILLED', capacity: 500 }, mgr);
  const bins = (await h.api('GET', '/bins', undefined, mgr)).body;
  const r1 = bins.find((b) => b.location_code === 'COLD-R1');
  const shrink = await h.api('PUT', `/bins/${r1.id}`, { capacity: 10 }, mgr);
  const del = await h.api('DELETE', `/bins/${r1.id}`, undefined, mgr);
  const setFill = await h.api('PUT', `/bins/${r1.id}`, { current_fill: 0 }, mgr);
  observe('TC-E1-09', { create: [created.status, created.body.location_code], shrinkBelowFill: [shrink.status, shrink.body.error], deleteUsed: del.status, setFill: setFill.status });
  assert.equal(created.status, 201);
  assert.equal(created.body.location_code, 'COLD-R9');
  assert.equal(shrink.status, 422);
  assert.equal(del.status, 409);
  assert.equal(setFill.status, 400);
});

test('TC-E1-10 FR4 batch rules: perishable needs expiry, storage must match, no duplicates', async () => {
  const paneer = await bySku('GRO-DAI-003');
  const bins = (await h.api('GET', '/bins', undefined, mgr)).body;
  const cold = bins.find((b) => b.location_code === 'COLD-R3');
  const dry = bins.find((b) => b.location_code === 'DRY-A-05');
  const noExpiry = await h.api('POST', '/batches', { product_id: paneer.id, batch_number: 'B-PNR-T1', bin_id: cold.id }, mgr);
  const wrongStore = await h.api('POST', '/batches', { product_id: paneer.id, batch_number: 'B-PNR-T2', bin_id: dry.id, expiry_date: '2030-01-01' }, mgr);
  const ok = await h.api('POST', '/batches', { product_id: paneer.id, batch_number: 'B-PNR-T3', bin_id: cold.id, expiry_date: '2030-01-01' }, mgr);
  const dup = await h.api('POST', '/batches', { product_id: paneer.id, batch_number: 'B-PNR-T3', bin_id: cold.id, expiry_date: '2030-01-01' }, mgr);
  observe('TC-E1-10', { noExpiry: noExpiry.status, wrongStorage: [wrongStore.status, wrongStore.body.error], created: [ok.status, ok.body.quantity], duplicate: dup.status });
  assert.equal(noExpiry.status, 400);
  assert.equal(wrongStore.status, 422);
  assert.equal(ok.status, 201);
  assert.equal(ok.body.quantity, 0);
  assert.equal(dup.status, 409);
});

test('TC-E1-11 FR2 failure: product with ledger history cannot be deleted', async () => {
  const rice = await bySku('GRO-STA-001');
  const r = await h.api('DELETE', `/products/${rice.id}`, undefined, mgr);
  observe('TC-E1-11', { status: r.status, error: r.body.error });
  assert.equal(r.status, 409);
});

test('TC-E1-12 FR5 low-stock and expiry alerts computed from ledger balances', async () => {
  const s = (await h.api('GET', '/products/stats', undefined, mgr)).body;
  const low = s.lowStockList.map((p) => p.sku);
  observe('TC-E1-12', { lowStock: s.lowStock, outOfStock: s.outOfStock, expiredBatches: s.expired, expiringSoon: s.expiringSoon, lowStockList: low });
  assert.ok(low.includes('GRO-STA-003'));   // Jowar 22 <= 25
  assert.ok(low.includes('GRO-DAI-004'));   // Eggs 12 <= 20
  assert.ok(low.includes('GRO-PUL-002'));   // Moong 0 (out of stock)
  assert.equal(s.expired, 1);               // B-CRD-1115
});

test('TC-E1-13 FR7 security: E1 endpoints need a token; writes need a master-data role', async () => {
  const noToken = await h.api('GET', '/products');
  const dispatch = await h.token('dispatch');
  const read = await h.api('GET', '/products', undefined, dispatch);
  const write = await h.api('POST', '/categories', { name: 'Should fail' }, dispatch);
  observe('TC-E1-13', { noToken: noToken.status, dispatchRead: read.status, dispatchWrite: [write.status, write.body.error] });
  assert.equal(noToken.status, 401);
  assert.equal(read.status, 200);
  assert.equal(write.status, 403);
});

test('TC-E1-21 FR1/NFR1 paging: limit/offset pages join up to the full list; total in X-Total-Count; bad values -> 400', async () => {
  const t = await h.token('manager');
  const get = (qs) => h.api('GET', `/products${qs}`, undefined, t);
  const all = await get('');
  const pages = [];
  for (let offset = 0; offset < all.body.length; offset += 7) pages.push(await get(`?limit=7&offset=${offset}`));
  const past = await get(`?limit=7&offset=${all.body.length}`);
  const search = await get('?search=rice&limit=1');
  const searchAll = await get('?search=rice');
  const soon = await get('?expiry=SOON&limit=1');
  const soonAll = await get('?expiry=SOON');
  const bad = [];
  for (const qs of ['?limit=0', '?limit=-1', '?limit=abc', '?limit=1.5', '?offset=-1']) bad.push((await get(qs)).status);
  observe('TC-E1-21', { all: all.body.length, totalHeader: all.total, pageSizes: pages.map((p) => p.body.length), pastEnd: past.body.length,
    searchTotal: search.total, expiryTotal: soon.total, badValues: bad });
  assert.deepEqual(pages.flatMap((p) => p.body.map((x) => x.id)), all.body.map((x) => x.id));
  assert.ok([all, past, ...pages].every((p) => p.total === String(all.body.length)));
  assert.deepEqual(past.body, []);
  assert.equal(search.total, String(searchAll.body.length));
  assert.equal(soon.total, String(soonAll.body.length));
  assert.deepEqual(bad, [400, 400, 400, 400, 400]);
});
