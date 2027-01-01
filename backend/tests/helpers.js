// Test harness: rebuilds a separate test database (<DB_NAME>_test) from
// schema.sql + data.sql, starts the real Express app on a free port, and
// records each test's observed result for the Sprint 2 handbook.
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const baseName = process.env.DB_NAME || 'hubballi_wms';
process.env.DB_NAME = process.env.TEST_DB_NAME || `${baseName}_test`;
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-secret';
// Tests run on the fixed fixture (known quantities), not the Kaggle demo data.
// scripts/kpi.js sets SEED_SQL_FILE itself to measure on the Kaggle data.
if (!process.env.SEED_SQL_FILE) process.env.SEED_SQL_FILE = path.join(__dirname, '..', '..', 'database', 'test_fixture.sql');

const mysql = require('mysql2/promise');
const db = require('../db/init');
const { initEngines } = require('../core/registry');
const { app } = require('../server');

const observations = [];

async function startHarness() {
  const { host, port, user, password, database } = db.config;
  const conn = await mysql.createConnection({ host, port, user, password });
  await conn.query(`DROP DATABASE IF EXISTS \`${database}\``);
  await conn.end();
  await db.initDatabase();
  await initEngines();
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function api(method, url, body, token, raw, headers = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, body: data, correlationId: res.headers.get('x-correlation-id'), total: res.headers.get('x-total-count') };
  }

  const tokens = {};
  async function token(username) {
    if (!tokens[username]) {
      const r = await api('POST', '/auth/login', { username, password: `${username}123` });
      if (r.status !== 200) throw new Error(`login ${username} failed: ${r.status}`);
      tokens[username] = r.body.token;
    }
    return tokens[username];
  }

  async function close() {
    await new Promise((r) => server.close(r));
    await db.closeDatabase();
  }

  // Look-ups by business key, so tests do not depend on auto-increment ids
  async function ids() {
    const t = await token('manager');
    const [products, bins, batches] = await Promise.all([
      api('GET', '/products', undefined, t), api('GET', '/bins', undefined, t), api('GET', '/batches?include_empty=true', undefined, t)]);
    return {
      product: (sku) => products.body.find((x) => x.sku === sku).id,
      bin: (code) => bins.body.find((x) => x.location_code === code).id,
      batch: (num) => batches.body.find((x) => x.batch_number === num).id,
    };
  }

  // NFR2 invariant: ledger, balances, bin fill and reservations all agree
  async function invariants() {
    const q = (sql) => db.getAll(sql);
    const [badBalances, badBins, badReserved, badBatchResv, negative] = await Promise.all([
      q(`SELECT s.product_id, s.bin_id FROM stock_balance s LEFT JOIN stock_ledger l ON l.product_id = s.product_id AND l.bin_id = s.bin_id
         GROUP BY s.product_id, s.bin_id, s.available_qty HAVING s.available_qty <> COALESCE(SUM(l.quantity), 0)`),
      q(`SELECT b.bin_id FROM bins b LEFT JOIN stock_balance s ON s.bin_id = b.bin_id
         GROUP BY b.bin_id, b.current_fill HAVING b.current_fill <> COALESCE(SUM(s.available_qty), 0)`),
      q(`SELECT s.product_id, s.bin_id FROM stock_balance s
         LEFT JOIN (SELECT product_id, bin_id, SUM(pick_qty) AS q FROM pick_lists WHERE status IN ('RESERVED','PICKED') GROUP BY product_id, bin_id) p
           ON p.product_id = s.product_id AND p.bin_id = s.bin_id
         WHERE s.reserved_qty <> COALESCE(p.q, 0)`),
      q(`SELECT r.batch_id, r.bin_id FROM batch_reservations r
         LEFT JOIN (SELECT batch_id, bin_id, SUM(pick_qty) AS q FROM pick_lists WHERE status IN ('RESERVED','PICKED') GROUP BY batch_id, bin_id) p
           ON p.batch_id = r.batch_id AND p.bin_id = r.bin_id
         WHERE r.reserved_qty <> COALESCE(p.q, 0)`),
      q(`SELECT product_id, bin_id FROM stock_balance WHERE available_qty < 0 OR reserved_qty < 0 OR reserved_qty > available_qty`),
    ]);
    const rows = (await db.getOne('SELECT COUNT(*) AS n FROM stock_ledger')).n;
    return { ledgerRows: rows, mismatchedBalances: badBalances.length, mismatchedBins: badBins.length,
      mismatchedReservations: badReserved.length + badBatchResv.length, negativeOrOverReserved: negative.length };
  }

  const serverAddress = () => base;
  return { api, token, close, db, ids, invariants, serverAddress };
}

// Record what a test actually observed (shown in tests/results/*.json)
function observe(id, data) {
  observations.push({ id, ...data, at: new Date().toISOString() });
}

function writeResults(file) {
  fs.mkdirSync(path.join(__dirname, 'results'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'results', file), JSON.stringify(observations, null, 2) + '\n');
}

module.exports = { startHarness, observe, writeResults };
