// ====================================================================
// MySQL data layer (mysql2, pure JavaScript - no native build needed)
// Connection settings come from backend/.env (see .env.example).
// On startup: creates the database if missing, runs database/schema.sql,
// and seeds database/data.sql when the tables are empty.
// ====================================================================
const mysql = require('mysql2/promise');
const path = require('path');
const fs = require('fs');

const SCHEMA_SQL_PATH = path.join(__dirname, '..', '..', 'database', 'schema.sql');
const DATA_SQL_PATH = path.join(__dirname, '..', '..', 'database', 'data.sql');
const TRIGGERS_SQL_PATH = path.join(__dirname, '..', '..', 'database', 'audit_triggers.sql');

// Seconds a statement waits for a row lock before failing with
// ER_LOCK_WAIT_TIMEOUT (MySQL default is 50 s). Short, so a stuck request
// fails fast and is retried instead of hanging the API.
const LOCK_WAIT_TIMEOUT_S = Number(process.env.DB_LOCK_WAIT_TIMEOUT) || 5;
const RETRYABLE = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);
const MAX_ATTEMPTS = 3;

const config = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'hubballi_wms',
};

let pool = null;
let triggersInstalled = false;

async function initDatabase() {
  // 1. Create the database if it does not exist (separate connection, no DB selected)
  const admin = await mysql.createConnection({
    host: config.host, port: config.port, user: config.user, password: config.password,
  });
  await admin.query(
    `CREATE DATABASE IF NOT EXISTS \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await admin.end();

  // 2. Connection pool for the app
  pool = mysql.createPool({
    ...config,
    waitForConnections: true,
    connectionLimit: 10,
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
    console.log('  Seeding database from database/data.sql...');
    await pool.query(fs.readFileSync(DATA_SQL_PATH, 'utf-8'));
    console.log('  Seeded users, categories, bins, products, batches and opening ledger');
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
    const conn = await pool.getConnection();
    try {
      await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback().catch(() => {});
      if (RETRYABLE.has(err.code) && attempt < MAX_ATTEMPTS) {
        retryCount += 1;
        continue;
      }
      throw err;
    } finally {
      conn.release();
    }
  }
}

let retryCount = 0;
const stats = () => ({ retries: retryCount, triggersInstalled, lockWaitTimeoutSeconds: LOCK_WAIT_TIMEOUT_S });

async function closeDatabase() {
  if (pool) await pool.end();
}

module.exports = { initDatabase, closeDatabase, getAll, getOne, runQuery, insertAndGetId, withTransaction, config, stats };
