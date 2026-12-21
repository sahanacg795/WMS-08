// ====================================================================
// MySQL data layer (mysql2, pure JavaScript - no native build needed)
// Connection settings come from backend/.env (see .env.example).
// On startup: creates the database if missing, runs database/schema.sql,
// and seeds database/data.sql when the tables are empty.
// ====================================================================
const mysql = require('mysql2/promise');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { HttpError } = require('../core/errors');

const SCHEMA_SQL_PATH = path.join(__dirname, '..', '..', 'database', 'schema.sql');
// Seed file loaded into an empty database. Default: database/data.sql, the
// demo data imported from the Kaggle grocery inventory dataset
// (scripts/import-kaggle.js). The automated tests set SEED_SQL_FILE to
// database/test_fixture.sql, a small fixed data set with known quantities.
const DATA_SQL_PATH = process.env.SEED_SQL_FILE
  ? path.resolve(process.env.SEED_SQL_FILE)
  : path.join(__dirname, '..', '..', 'database', 'data.sql');
const TRIGGERS_SQL_PATH = path.join(__dirname, '..', '..', 'database', 'audit_triggers.sql');

// Seconds a statement waits for a row lock before failing with
// ER_LOCK_WAIT_TIMEOUT (MySQL default is 50 s). Short, so a stuck request
// fails fast and is retried instead of hanging the API.
const LOCK_WAIT_TIMEOUT_S = Number(process.env.DB_LOCK_WAIT_TIMEOUT) || 3;
const RETRYABLE = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);
const MAX_ATTEMPTS = 3;
// Full-jitter exponential backoff between retries (mentor items 19, 31, 39):
// wait random(0, min(CAP, BASE * 2^attempt)) ms, so transactions that just
// deadlocked do not all retry at the same moment and collide again.
const BACKOFF_BASE_MS = 25;
const BACKOFF_CAP_MS = 400;
// Requests waiting for a free pool connection. Beyond this the pool fails
// fast (POOL_ENQUEUELIMIT) and the API answers 503 instead of piling up.
const POOL_QUEUE_LIMIT = 200;
const backoffMs = (attempt) => Math.floor(Math.random() * Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** attempt));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const config = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'hubballi_wms',
};

let pool = null;
let triggersInstalled = false;

// Fingerprint of the files a database is built from (tables + seed data).
// Line endings are normalised so Windows and macOS/Linux checkouts match.
function dataFingerprint() {
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf-8').replace(/\r\n/g, '\n') : '');
  return crypto.createHash('sha256').update(read(SCHEMA_SQL_PATH)).update('\0').update(read(DATA_SQL_PATH)).digest('hex').slice(0, 16);
}

// Set DB_AUTO_REBUILD=false in backend/.env to keep an outdated database.
const AUTO_REBUILD = !/^(0|false|no)$/i.test(process.env.DB_AUTO_REBUILD || '');

async function initDatabase() {
  // 1. Create the database if it does not exist (separate connection, no DB
  //    selected). If it exists but was built from an older schema.sql or seed
  //    file (fingerprint differs, or it predates fingerprints), drop it and
  //    build it again, so the current tables and data are always loaded.
  const admin = await mysql.createConnection({
    host: config.host, port: config.port, user: config.user, password: config.password,
  });
  const fingerprint = dataFingerprint();
  const [[{ tables }]] = await admin.query(
    'SELECT COUNT(*) AS tables FROM information_schema.tables WHERE table_schema = ?', [config.database]);
  if (tables > 0) {
    let built = null;
    try {
      const [[row]] = await admin.query(`SELECT meta_value FROM \`${config.database}\`.schema_meta WHERE meta_key = 'data_fingerprint'`);
      built = row ? row.meta_value : null;
    } catch { /* no schema_meta table: built before fingerprints existed */ }
    if (built !== fingerprint) {
      if (AUTO_REBUILD) {
        console.log(`  Database "${config.database}" was built from older tables/data: dropping it and loading the current schema and seed data...`);
        await admin.query(`DROP DATABASE \`${config.database}\``);
      } else {
        console.warn(`  WARNING: database "${config.database}" was built from older tables/data (DB_AUTO_REBUILD=false). Run "npm run db:reset --prefix backend" to rebuild it.`);
      }
    }
  }
  await admin.query(
    `CREATE DATABASE IF NOT EXISTS \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await admin.end();

  // 2. Connection pool for the app
  pool = mysql.createPool({
    ...config,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: POOL_QUEUE_LIMIT,
    multipleStatements: true, // needed to run the .sql scripts
    decimalNumbers: true,     // DECIMAL -> JS number (not string)
    dateStrings: true,        // DATE/DATETIME -> 'YYYY-MM-DD' strings (no timezone shifts)
    timezone: 'local',
  });
  pool.pool.on('connection', (c) => c.query(`SET SESSION innodb_lock_wait_timeout = ${LOCK_WAIT_TIMEOUT_S}`));

  // 3. Refuse to run on a database built by the older (pre-ledger) schema,
  //    where stock lived in products.quantity. `npm run db:reset` rebuilds it.
  const [[old]] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.columns
     WHERE table_schema = ? AND table_name = 'products' AND column_name = 'quantity'`,
    [config.database]
  );
  if (old.n > 0) {
    const err = new Error(
      `Database "${config.database}" uses the old schema (stock in products.quantity). ` +
      'Run "npm run db:reset --prefix backend" to rebuild it with the ledger design (this deletes its data).'
    );
    err.code = 'OLD_SCHEMA';
    throw err;
  }

  // 4. Tables, then the E4 append-only triggers on audit_log
  await pool.query(fs.readFileSync(SCHEMA_SQL_PATH, 'utf-8'));
  try {
    await pool.query(fs.readFileSync(TRIGGERS_SQL_PATH, 'utf-8'));
    triggersInstalled = true;
  } catch (err) {
    triggersInstalled = false;
    console.warn(`  WARNING: audit_log append-only triggers not installed (${err.code}: ${err.sqlMessage || err.message}).`);
    console.warn('           Run database/audit_triggers.sql as a MySQL admin, or SET GLOBAL log_bin_trust_function_creators = 1.');
  }
  console.log(`  MySQL connected: ${config.user}@${config.host}:${config.port}/${config.database}`);

  // 5. Seed when empty
  const [[{ users }]] = await pool.query('SELECT COUNT(*) AS users FROM users');
  if (users === 0 && fs.existsSync(DATA_SQL_PATH)) {
    console.log(`  Seeding database from ${path.relative(path.join(__dirname, '..', '..'), DATA_SQL_PATH)}...`);
    await pool.query(fs.readFileSync(DATA_SQL_PATH, 'utf-8'));
    console.log('  Seeded users, categories, bins, products, batches and opening ledger');
    await pool.query(
      "INSERT INTO schema_meta (meta_key, meta_value) VALUES ('data_fingerprint', ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
      [fingerprint]);
  }
  return pool;
}

// Query helpers
// `conn` is optional: pass the connection from withTransaction() to run
// inside a transaction; otherwise the pool is used.
async function getAll(sql, params = [], conn = pool) {
  const [rows] = await conn.query(sql, params);
  return rows;
}

async function getOne(sql, params = [], conn = pool) {
  const [rows] = await conn.query(sql, params);
  return rows[0] || null;
}

async function runQuery(sql, params = [], conn = pool) {
  const [result] = await conn.query(sql, params);
  return result; // { affectedRows, insertId, ... }
}

async function insertAndGetId(sql, params = [], conn = pool) {
  const [result] = await conn.query(sql, params);
  return result.insertId;
}

// Runs fn(conn) in a single transaction: commits if it resolves, rolls
// back if it throws. A deadlock or lock-wait timeout rolls back and runs
// fn again (up to MAX_ATTEMPTS), so fn must not have side effects outside
// the transaction. Used by E1 receiving, E2 transactions and E3 orders.
//
// Isolation READ COMMITTED: the engines decide on values they read AFTER
// taking row locks (balance, reservations, batch stock). Under MySQL's
// default REPEATABLE READ those plain reads came from the snapshot taken at
// the transaction's first read, so a stock-out could miss a reservation
// committed while it waited for the lock and take reserved stock (defect
// found by KPI-NFR2 run 1; see docs/defect-log.md). READ COMMITTED makes
// every read see the latest committed data once the lock is held.
async function withTransaction(fn) {
  for (let attempt = 1; ; attempt++) {
    let conn;
    try {
      conn = await pool.getConnection();
    } catch (err) {
      // Pool queue full (queueLimit reached): fail fast with 503
      if (err.code === 'POOL_ENQUEUELIMIT' || /Queue limit reached/i.test(err.message)) {
        throw new HttpError(503, 'The warehouse API is overloaded; retry with the same idempotency_key',
          { retryable: true, retry_after_seconds: 1, cause: 'POOL_QUEUE_FULL' });
      }
      throw err;
    }
    let failure;
    try {
      await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback().catch(() => {});
      failure = err;
    } finally {
      conn.release();
    }
    if (RETRYABLE.has(failure.code) && attempt < MAX_ATTEMPTS) {
      retryCount += 1;
      await sleep(backoffMs(attempt));
      continue;
    }
    if (RETRYABLE.has(failure.code)) {
      // Still contended after MAX_ATTEMPTS: tell the client to retry later
      // with the SAME idempotency key (safe: nothing was committed).
      throw new HttpError(503, 'The warehouse is busy (lock contention); retry with the same idempotency_key',
        { retryable: true, retry_after_seconds: 1, cause: failure.code });
    }
    throw failure;
  }
}

let retryCount = 0;
const stats = () => ({ retries: retryCount, triggersInstalled, lockWaitTimeoutSeconds: LOCK_WAIT_TIMEOUT_S });

async function closeDatabase() {
  if (pool) await pool.end();
}

module.exports = { initDatabase, closeDatabase, getAll, getOne, runQuery, insertAndGetId, withTransaction, config, stats };
