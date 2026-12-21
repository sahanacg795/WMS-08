#!/usr/bin/env node
// ====================================================================
// KPI measurement for the Sprint 1 non-functional targets
//   NFR1  response time under 2 seconds for stock queries
//   NFR2  100% data consistency across concurrent operations
// Runs against a separate test database (<DB_NAME>_test, rebuilt), never
// your working data:   npm run kpi --prefix backend
// Output: backend/tests/results/kpi.json (environment, workload, raw numbers)
// ====================================================================
const os = require('os');
const fs = require('fs');
const path = require('path');
// Measure on the Kaggle demo data (database/data.sql), not the small test fixture
if (!process.env.SEED_SQL_FILE) process.env.SEED_SQL_FILE = path.join(__dirname, '..', '..', 'database', 'data.sql');
const { startHarness } = require('../tests/helpers');

const RUNS = Number(process.env.KPI_RUNS) || 3;
const REQUESTS = Number(process.env.KPI_REQUESTS) || 300;
const CONCURRENCY = Number(process.env.KPI_CONCURRENCY) || 10;
const EXTRA_PRODUCTS = Number(process.env.KPI_EXTRA_PRODUCTS) || 500;
const NFR2_OPS = Number(process.env.KPI_NFR2_OPS) || 200;
const TARGET_MS = 2000;

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
const round = (x) => Math.round(x * 10) / 10;

async function pool(n, limit, fn) {
  let next = 0;
  const out = new Array(n);
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < n) { const i = next++; out[i] = await fn(i); }
  }));
  return out;
}

(async () => {
  const h = await startHarness();
  const t = { manager: await h.token('manager'), receiving: await h.token('receiving'), dispatch: await h.token('dispatch'), order: await h.token('order'), warehouse: await h.token('warehouse') };
  const started = Date.now();

  // Workload: the Kaggle products + EXTRA_PRODUCTS more, each received through E2
  const bins = (await h.api('GET', '/bins?storage_type=AMBIENT', undefined, t.manager)).body;
  for (const b of bins) await h.db.runQuery('UPDATE bins SET capacity = 1000000 WHERE bin_id = ?', [b.bin_id]); // room for the extra stock
  await pool(EXTRA_PRODUCTS, CONCURRENCY, async (i) => {
    const sku = `KPI-${String(i).padStart(5, '0')}`;
    const p = (await h.api('POST', '/products', { sku, name: `KPI load item ${i}`, unit: 'pcs', price: 10, reorder_level: 5, storage_type: 'AMBIENT' }, t.manager)).body;
    const bin = bins[i % bins.length];
    const b = (await h.api('POST', '/batches', { product_id: p.id, batch_number: `B-${sku}`, bin_id: bin.bin_id }, t.manager)).body;
    const r = await h.api('POST', '/transactions', { type: 'STOCK_IN', product_id: p.id, bin_id: bin.bin_id, batch_id: b.batch_id, quantity: 100, idempotency_key: `kpi-seed-${i}` }, t.receiving);
    if (r.status !== 200) throw new Error(`workload seed failed: ${r.status} ${JSON.stringify(r.body)}`);
  });
  const products = (await h.api('GET', '/products', undefined, t.manager)).body;
  const workload = { products: products.length, ledger_rows: (await h.db.getOne('SELECT COUNT(*) AS n FROM stock_ledger')).n, seconds_to_build: round((Date.now() - started) / 1000) };

  // NFR1: latency of the stock queries, RUNS x REQUESTS at CONCURRENCY
  const queries = {
    'GET /api/products?sku= (hash-map lookup)': (i) => `/products?sku=${products[i % products.length].sku}`,
    'GET /api/stock/availability?product_id=': (i) => `/stock/availability?product_id=${products[i % products.length].id}`,
    'GET /api/stock/fefo?product_id=&quantity=': (i) => `/stock/fefo?product_id=${products[i % products.length].id}&quantity=5`,
    'GET /api/products (full list with balances)': () => '/products',
  };
  const nfr1 = {};
  for (const [name, url] of Object.entries(queries)) {
    nfr1[name] = [];
    for (let run = 1; run <= RUNS; run++) {
      const times = await pool(REQUESTS, CONCURRENCY, async (i) => {
        const s = process.hrtime.bigint();
        const r = await h.api('GET', url(i), undefined, t.manager);
        if (r.status !== 200) throw new Error(`${name} -> ${r.status}`);
        return Number(process.hrtime.bigint() - s) / 1e6;
      });
      times.sort((a, b) => a - b);
      nfr1[name].push({ run, requests: REQUESTS, p50_ms: round(pct(times, 50)), p95_ms: round(pct(times, 95)), p99_ms: round(pct(times, 99)), max_ms: round(times[times.length - 1]) });
    }
  }
  const worstP95 = Math.max(...Object.values(nfr1).flat().map((r) => r.p95_ms));
  const worstMax = Math.max(...Object.values(nfr1).flat().map((r) => r.max_ms));

  // NFR2: concurrent mixed operations on shared stock, then the invariant check
  const nfr2 = [];
  const hot = products.filter((p) => p.sku.startsWith('KPI-')).slice(0, 5); // 5 hot products, many writers each
  for (let run = 1; run <= RUNS; run++) {
    const orders = [];
    for (let i = 0; i < 10; i++) {
      orders.push((await h.api('POST', '/orders', { customer_ref: `KPI-R${run}-${i}`, lines: [{ product_id: hot[i % hot.length].id, quantity: 15 }] }, t.order)).body.order_id);
    }
    const avail = {};
    for (const p of hot) avail[p.id] = (await h.api('GET', `/stock/availability?product_id=${p.id}`, undefined, t.manager)).body;
    const ops = [];
    for (let i = 0; i < NFR2_OPS; i++) {
      const p = hot[i % hot.length];
      const b = avail[p.id].batches[0];
      const kind = i % 4;
      if (kind === 0 && i < 40) ops.push(() => h.api('POST', `/orders/${orders[(i / 4) % 10]}/allocate`, undefined, t.order));
      else if (kind <= 1) ops.push(() => h.api('POST', '/transactions', { type: 'STOCK_OUT', product_id: p.id, bin_id: b.bin_id, batch_id: b.batch_id, quantity: 7, idempotency_key: `kpi-r${run}-out-${i}` }, t.dispatch));
      else if (kind === 2) ops.push(() => h.api('POST', '/transactions', { type: 'STOCK_IN', product_id: p.id, bin_id: b.bin_id, batch_id: b.batch_id, quantity: 3, idempotency_key: `kpi-r${run}-in-${i}` }, t.receiving));
      else ops.push(() => h.api('POST', '/transactions', { type: 'STOCK_IN', product_id: p.id, bin_id: b.bin_id, batch_id: b.batch_id, quantity: 3, idempotency_key: `kpi-r${run}-in-${i - 1}` }, t.receiving)); // replay
    }
    const s = Date.now();
    const res = await Promise.all(ops.map((f) => f()));
    const codes = {};
    for (const r of res) codes[r.status] = (codes[r.status] || 0) + 1;
    const inv = await h.invariants();
    const mismatches = inv.mismatchedBalances + inv.mismatchedBins + inv.mismatchedReservations + inv.negativeOrOverReserved;
    nfr2.push({ run, operations: res.length, wall_ms: Date.now() - s, status_counts: codes, ...inv, mismatches });
    for (const oid of orders) await h.api('POST', `/orders/${oid}/cancel`, undefined, t.order);
  }
  const { stats } = require('../db/init');
  const result = {
    measured_at: new Date().toISOString(),
    environment: { node: process.version, platform: `${os.type()} ${os.release()} ${os.arch()}`, cpus: os.cpus().length, cpu_model: os.cpus()[0] && os.cpus()[0].model,
      memory_gb: round(os.totalmem() / 2 ** 30), database: (await h.db.getOne('SELECT VERSION() AS v')).v },
    workload: { ...workload, runs: RUNS, requests_per_run: REQUESTS, concurrency: CONCURRENCY, nfr2_operations_per_run: NFR2_OPS },
    NFR1: { target: `p95 and max < ${TARGET_MS} ms for every stock query`, worst_p95_ms: worstP95, worst_max_ms: worstMax, met: worstMax < TARGET_MS, runs: nfr1 },
    NFR2: { target: '0 mismatches between ledger, balances, bin fill and reservations; 0 server errors', met: nfr2.every((r) => r.mismatches === 0 && !r.status_counts[500]), runs: nfr2 },
    db: stats(),
  };
  const out = path.join(__dirname, '..', 'tests', 'results', 'kpi.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ NFR1: { worst_p95_ms: worstP95, worst_max_ms: worstMax, met: result.NFR1.met }, NFR2: nfr2.map((r) => ({ run: r.run, mismatches: r.mismatches, codes: r.status_counts })), workload: result.workload }, null, 1));
  console.log(`Saved ${out}`);
  await h.close();
})().catch((err) => { console.error('KPI run failed:', err.message); process.exit(1); });
