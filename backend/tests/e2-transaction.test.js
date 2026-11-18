// E2 Transaction & Concurrency Management Engine - engine-level tests (Sprint 2, Gate 3)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startHarness, observe, writeResults } = require('./helpers');

let h;
let T = {}; // tokens by role
const ids = {};
let seq = 0;
const key = (p) => `${p}-${process.pid}-${++seq}`;

before(async () => {
  h = await startHarness();
  for (const u of ['admin', 'manager', 'receiving', 'warehouse', 'order', 'dispatch']) T[u] = await h.token(u);
  const products = (await h.api('GET', '/products', undefined, T.manager)).body;
  const bins = (await h.api('GET', '/bins', undefined, T.manager)).body;
  const batches = (await h.api('GET', '/batches?include_empty=true', undefined, T.manager)).body;
  const p = (sku) => products.find((x) => x.sku === sku).id;
  const b = (code) => bins.find((x) => x.location_code === code).id;
  const bt = (num) => batches.find((x) => x.batch_number === num).id;
  Object.assign(ids, {
    rice: p('GRO-STA-001'), eggs: p('GRO-DAI-004'), curd: p('GRO-DAI-002'), paneer: p('GRO-DAI-003'),
    binRice: b('DRY-A-01'), binEggs: b('COLD-R4'), binCurd: b('COLD-R2'), binPaneer: b('COLD-R3'),
    spareDry: b('DRY-A-05'), spareCold: b('COLD-R8'),
    bRice: bt('B-RICE-1102'), bEggs: bt('B-EGG-1113'), bCurdOld: bt('B-CRD-1115'), bPaneer: bt('B-PNR-1114'),
  });
});
after(async () => {
  writeResults('e2-transaction.json');
  await h.close();
});

const txn = (body, who = 'manager') => h.api('POST', '/transactions', body, T[who]);
const balance = async (productId, binId) => {
  const r = await h.api('GET', `/stock/availability?product_id=${productId}&bin_id=${binId}`, undefined, T.manager);
  return r.body.available_qty;
};
const ledgerCount = async () => (await h.db.getOne('SELECT COUNT(*) AS n FROM stock_ledger')).n;

test('TC-E2-01 FR7/UC01 login: valid -> token, wrong password -> 401, missing token -> 401', async () => {
  const ok = await h.api('POST', '/auth/login', { username: 'warehouse', password: 'warehouse123' });
  const bad = await h.api('POST', '/auth/login', { username: 'warehouse', password: 'nope' });
  const noTok = await h.api('GET', '/transactions');
  const junkTok = await h.api('GET', '/transactions', undefined, 'not.a.jwt');
  observe('TC-E2-01', { valid: [ok.status, ok.body.role, typeof ok.body.token], wrongPassword: [bad.status, bad.body.error], noToken: noTok.status, invalidToken: junkTok.status });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.role, 'WAREHOUSE');
  assert.ok(ok.body.token.split('.').length === 3);
  assert.equal(bad.status, 401);
  assert.equal(noTok.status, 401);
  assert.equal(junkTok.status, 401);
});

test('TC-E2-02 FR7 passwords are stored as bcrypt hashes and never returned', async () => {
  const row = await h.db.getOne("SELECT password_hash FROM users WHERE username = 'admin'");
  const users = await h.api('GET', '/auth/users', undefined, T.admin);
  observe('TC-E2-02', { hashPrefix: row.password_hash.slice(0, 4), usersEndpointFields: Object.keys(users.body[0]) });
  assert.match(row.password_hash, /^\$2[aby]\$10\$/);
  assert.ok(!('password' in users.body[0]) && !('password_hash' in users.body[0]));
});

test('TC-E2-03 FR7 RBAC: wrong role -> 403 for stock-out, user admin and master data', async () => {
  const orderOut = await txn({ type: 'STOCK_OUT', product_id: ids.rice, bin_id: ids.binRice, batch_id: ids.bRice, quantity: 1, idempotency_key: key('rbac') }, 'order');
  const mgrUsers = await h.api('GET', '/auth/users', undefined, T.manager);
  const recvReset = await h.api('POST', '/auth/reset', { identifier: 'order', newRole: 'ADMIN' }, T.receiving);
  observe('TC-E2-03', { orderStaffStockOut: [orderOut.status, orderOut.body.error], managerListUsers: mgrUsers.status, receivingResetsRole: recvReset.status });
  assert.equal(orderOut.status, 403);
  assert.equal(mgrUsers.status, 403);
  assert.equal(recvReset.status, 403);
});

test('TC-E2-04 FR2 normal STOCK_IN: ledger row + balance + bin fill change together', async () => {
  const before = await balance(ids.rice, ids.binRice);
  const fillBefore = (await h.api('GET', `/bins/${ids.binRice}`, undefined, T.manager)).body.current_fill;
  const r = await txn({ type: 'stock-in', product_id: ids.rice, bin_id: ids.binRice, batch_id: ids.bRice, quantity: 20, reference_type: 'GRN', reference_id: 'GRN-T1', idempotency_key: key('in') }, 'receiving');
  const fillAfter = (await h.api('GET', `/bins/${ids.binRice}`, undefined, T.manager)).body.current_fill;
  observe('TC-E2-04', { input: 'stock-in 20 x Rice -> DRY-A-01', status: r.status, response: r.body, balance: [before, await balance(ids.rice, ids.binRice)], binFill: [fillBefore, fillAfter] });
  assert.equal(r.status, 200);
  assert.equal(r.body.type, 'STOCK_IN');
  assert.equal(r.body.new_balance, before + 20);
  assert.equal(fillAfter, fillBefore + 20);
});

test('TC-E2-05 FR2 normal STOCK_OUT: signed ledger quantity, balance reduced', async () => {
  const before = await balance(ids.rice, ids.binRice);
  const r = await txn({ type: 'STOCK_OUT', product_id: ids.rice, bin_id: ids.binRice, batch_id: ids.bRice, quantity: 15, reference_type: 'DISPATCH', reference_id: '301', idempotency_key: key('out') }, 'dispatch');
  observe('TC-E2-05', { status: r.status, ledgerQuantity: r.body.quantity, balance: [before, r.body.new_balance] });
  assert.equal(r.status, 200);
  assert.equal(r.body.quantity, -15);
  assert.equal(r.body.new_balance, before - 15);
});

test('TC-E2-06 FR8 failure: insufficient stock -> 422 and nothing is written', async () => {
  const n = await ledgerCount();
  const before = await balance(ids.rice, ids.binRice);
  const r = await txn({ type: 'STOCK_OUT', product_id: ids.rice, bin_id: ids.binRice, batch_id: ids.bRice, quantity: 99999, idempotency_key: key('big') }, 'dispatch');
  observe('TC-E2-06', { status: r.status, error: r.body.error, ledgerRows: [n, await ledgerCount()], balance: [before, await balance(ids.rice, ids.binRice)] });
  assert.equal(r.status, 422);
  assert.equal(await ledgerCount(), n);
  assert.equal(await balance(ids.rice, ids.binRice), before);
});

test('TC-E2-07 FR8 idempotency: same key replayed -> 409 with the original result, applied once', async () => {
  const body = { type: 'STOCK_IN', product_id: ids.rice, bin_id: ids.binRice, batch_id: ids.bRice, quantity: 5, idempotency_key: key('idem') };
  const first = await txn(body, 'receiving');
  const again = await txn(body, 'receiving');
  observe('TC-E2-07', { first: [first.status, first.body.ledger_id, first.body.new_balance], replay: [again.status, again.body.original && again.body.original.ledger_id], balanceNow: await balance(ids.rice, ids.binRice) });
  assert.equal(first.status, 200);
  assert.equal(again.status, 409);
  assert.equal(again.body.original.ledger_id, first.body.ledger_id);
  assert.equal(await balance(ids.rice, ids.binRice), first.body.new_balance);
});

test('TC-E2-08 FR8/NFR2 concurrency: 10 simultaneous dispatches of 3 eggs from 12 -> exactly 4 succeed', async () => {
  const start = await balance(ids.eggs, ids.binEggs);
  const results = await Promise.all(Array.from({ length: 10 }, () =>
    txn({ type: 'STOCK_OUT', product_id: ids.eggs, bin_id: ids.binEggs, batch_id: ids.bEggs, quantity: 3, idempotency_key: key('race') }, 'dispatch')));
  const codes = results.map((r) => r.status);
  const ok = codes.filter((c) => c === 200).length;
  const end = await balance(ids.eggs, ids.binEggs);
  observe('TC-E2-08', { input: '10 parallel STOCK_OUT x3, start 12', status200: ok, status422: codes.filter((c) => c === 422).length, balance: [start, end] });
  assert.equal(start, 12);
  assert.equal(ok, 4);
  assert.equal(codes.filter((c) => c === 422).length, 6);
  assert.equal(end, 0);
});

test('TC-E2-09 FR8 concurrency: the same idempotency key sent 5 times at once -> 1 commit, 4 x 409', async () => {
  const body = { type: 'STOCK_IN', product_id: ids.paneer, bin_id: ids.binPaneer, batch_id: ids.bPaneer, quantity: 2, idempotency_key: key('dupe-race') };
  const before = await balance(ids.paneer, ids.binPaneer);
  const results = await Promise.all(Array.from({ length: 5 }, () => txn(body, 'receiving')));
  const codes = results.map((r) => r.status).sort();
  observe('TC-E2-09', { codes, balance: [before, await balance(ids.paneer, ids.binPaneer)] });
  assert.deepEqual(codes, [200, 409, 409, 409, 409]);
  assert.equal(await balance(ids.paneer, ids.binPaneer), before + 2);
});

test('TC-E2-10 FR2 TRANSFER: two ledger legs, both bins updated atomically', async () => {
  const srcBefore = await balance(ids.rice, ids.binRice);
  const r = await txn({ type: 'TRANSFER', product_id: ids.rice, bin_id: ids.binRice, to_bin_id: ids.spareDry, batch_id: ids.bRice, quantity: 10, idempotency_key: key('xfer') }, 'warehouse');
  const legs = await h.db.getAll('SELECT transaction_type, quantity, bin_id FROM stock_ledger WHERE ledger_id IN (?, ?)', r.body.ledger_ids);
  observe('TC-E2-10', { status: r.status, from: r.body.from, to: r.body.to, legs: legs.map((l) => `${l.transaction_type}:${l.quantity}`) });
  assert.equal(r.status, 200);
  assert.equal(r.body.from.new_balance, srcBefore - 10);
  assert.equal(r.body.to.new_balance, 10);
  assert.deepEqual(legs.map((l) => l.quantity).sort((a, b) => a - b), [-10, 10]);
});

test('TC-E2-11 grocery rule: transfer into a wrong-temperature bin -> 422, nothing written', async () => {
  const n = await ledgerCount();
  const r = await txn({ type: 'TRANSFER', product_id: ids.paneer, bin_id: ids.binPaneer, to_bin_id: ids.spareDry, batch_id: ids.bPaneer, quantity: 1, idempotency_key: key('temp') }, 'warehouse');
  observe('TC-E2-11', { status: r.status, error: r.body.error, ledgerRowsUnchanged: n === (await ledgerCount()) });
  assert.equal(r.status, 422);
  assert.equal(await ledgerCount(), n);
});

test('TC-E2-12 boundary: bin capacity exceeded -> 422', async () => {
  const r = await txn({ type: 'STOCK_IN', product_id: ids.rice, bin_id: ids.binRice, batch_id: ids.bRice, quantity: 1000, idempotency_key: key('cap') }, 'receiving');
  observe('TC-E2-12', { status: r.status, error: r.body.error });
  assert.equal(r.status, 422);
  assert.match(r.body.error, /capacity/);
});

test('TC-E2-13 FR2 ADJUSTMENT: reason required; cannot adjust below zero', async () => {
  const noReason = await txn({ type: 'ADJUSTMENT', product_id: ids.paneer, bin_id: ids.binPaneer, batch_id: ids.bPaneer, quantity: -1, idempotency_key: key('adj') }, 'warehouse');
  const tooMuch = await txn({ type: 'ADJUSTMENT', product_id: ids.paneer, bin_id: ids.binPaneer, batch_id: ids.bPaneer, quantity: -9999, reason: 'damage', idempotency_key: key('adj') }, 'warehouse');
  const ok = await txn({ type: 'ADJUSTMENT', product_id: ids.paneer, bin_id: ids.binPaneer, batch_id: ids.bPaneer, quantity: -2, reason: 'damaged packs', idempotency_key: key('adj') }, 'warehouse');
  observe('TC-E2-13', { noReason: noReason.status, belowZero: [tooMuch.status, tooMuch.body.error], valid: [ok.status, ok.body.quantity] });
  assert.equal(noReason.status, 400);
  assert.equal(tooMuch.status, 422);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.quantity, -2);
});

test('TC-E2-14 grocery rule: an expired batch cannot be dispatched (write-off adjustment allowed)', async () => {
  const out = await txn({ type: 'STOCK_OUT', product_id: ids.curd, bin_id: ids.binCurd, batch_id: ids.bCurdOld, quantity: 1, idempotency_key: key('exp') }, 'dispatch');
  const writeOff = await txn({ type: 'ADJUSTMENT', product_id: ids.curd, bin_id: ids.binCurd, batch_id: ids.bCurdOld, quantity: -150, reason: 'expired - written off', idempotency_key: key('exp') }, 'warehouse');
  observe('TC-E2-14', { dispatchExpired: [out.status, out.body.error], writeOff: [writeOff.status, writeOff.body.new_balance] });
  assert.equal(out.status, 422);
  assert.match(out.body.error, /expired/);
  assert.equal(writeOff.status, 200);
});

test('TC-E2-15 malformed input: bad JSON, unknown type, missing key, negative qty, batch of another product', async () => {
  const badJson = await h.api('POST', '/transactions', undefined, T.manager, '{"type": ');
  const badType = await txn({ type: 'TELEPORT', product_id: 1, bin_id: 1, batch_id: 1, quantity: 1, idempotency_key: key('m') });
  const noKey = await txn({ type: 'STOCK_IN', product_id: ids.rice, bin_id: ids.binRice, batch_id: ids.bRice, quantity: 1 });
  const negIn = await txn({ type: 'STOCK_IN', product_id: ids.rice, bin_id: ids.binRice, batch_id: ids.bRice, quantity: -5, idempotency_key: key('m') });
  const wrongBatch = await txn({ type: 'STOCK_OUT', product_id: ids.rice, bin_id: ids.binRice, batch_id: ids.bEggs, quantity: 1, idempotency_key: key('m') });
  observe('TC-E2-15', { badJson: badJson.status, unknownType: badType.status, missingKey: noKey.status, negativeStockIn: negIn.status, foreignBatch: [wrongBatch.status, wrongBatch.body.error] });
  for (const r of [badJson, badType, noKey, negIn, wrongBatch]) assert.equal(r.status, 400);
});

test('TC-E2-16 rollback: a failure after the first write leaves no partial ledger or balance change', async () => {
  const e1 = require('../engines/e1-inventory/interface');
  const txnService = require('../engines/e2-transaction/transactions.service');
  const real = e1.adjustBinFill;
  let calls = 0;
  e1.adjustBinFill = async (...args) => {   // fail on the 2nd leg of a transfer
    calls += 1;
    if (calls === 2) throw Object.assign(new Error('Simulated crash mid-transaction'), { code: 'SIMULATED' });
    return real(...args);
  };
  const n = await ledgerCount();
  const src = await balance(ids.rice, ids.binRice);
  const dst = await balance(ids.rice, ids.spareDry);
  let error;
  try {
    await txnService.createTransaction({ type: 'TRANSFER', product_id: ids.rice, bin_id: ids.binRice, to_bin_id: ids.spareDry, batch_id: ids.bRice, quantity: 3, idempotency_key: key('rb') }, { user_id: 4, role: 'WAREHOUSE' });
  } catch (err) {
    error = err.message;
  } finally {
    e1.adjustBinFill = real;
  }
  observe('TC-E2-16', { error, ledgerRows: [n, await ledgerCount()], source: [src, await balance(ids.rice, ids.binRice)], destination: [dst, await balance(ids.rice, ids.spareDry)] });
  assert.equal(error, 'Simulated crash mid-transaction');
  assert.equal(await ledgerCount(), n);
  assert.equal(await balance(ids.rice, ids.binRice), src);
  assert.equal(await balance(ids.rice, ids.spareDry), dst);
});

test('TC-E2-17 NFR2 invariant: every balance equals the sum of its ledger rows; every bin fill equals its balances', async () => {
  const badBalances = await h.db.getAll(`
    SELECT s.product_id, s.bin_id, s.available_qty, COALESCE(SUM(l.quantity), 0) AS ledger_sum
    FROM stock_balance s LEFT JOIN stock_ledger l ON l.product_id = s.product_id AND l.bin_id = s.bin_id
    GROUP BY s.product_id, s.bin_id, s.available_qty HAVING s.available_qty <> ledger_sum`);
  const badBins = await h.db.getAll(`
    SELECT b.bin_id, b.current_fill, COALESCE(SUM(s.available_qty), 0) AS held
    FROM bins b LEFT JOIN stock_balance s ON s.bin_id = b.bin_id
    GROUP BY b.bin_id, b.current_fill HAVING b.current_fill <> held`);
  const rows = (await h.db.getOne('SELECT COUNT(*) AS n FROM stock_ledger')).n;
  observe('TC-E2-17', { ledgerRows: rows, mismatchedBalances: badBalances.length, mismatchedBins: badBins.length });
  assert.equal(badBalances.length, 0);
  assert.equal(badBins.length, 0);
});

test('TC-E2-18 FR7 admin reset: admin can change a role; new password works; old one fails', async () => {
  const r = await h.api('POST', '/auth/reset', { identifier: 'order', newPassword: 'neworder1' }, T.admin);
  const oldPw = await h.api('POST', '/auth/login', { username: 'order', password: 'order123' });
  const newPw = await h.api('POST', '/auth/login', { username: 'order', password: 'neworder1' });
  observe('TC-E2-18', { reset: r.status, oldPassword: oldPw.status, newPassword: newPw.status });
  assert.equal(r.status, 200);
  assert.equal(oldPw.status, 401);
  assert.equal(newPw.status, 200);
});
