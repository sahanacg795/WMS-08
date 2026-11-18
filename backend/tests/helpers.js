// Test harness: rebuilds a separate test database (<DB_NAME>_test) from
// schema.sql + data.sql, starts the real Express app on a free port, and
// records each test's observed result for the Sprint 2 handbook.
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const baseName = process.env.DB_NAME || 'hubballi_wms';
process.env.DB_NAME = process.env.TEST_DB_NAME || `${baseName}_test`;
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-secret';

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

  async function api(method, url, body, token, raw) {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, body: data };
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

  return { api, token, close, db };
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
