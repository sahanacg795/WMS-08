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

const config = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'hubballi_wms',
};

let pool = null;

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

  // 4. Tables
  await pool.query(fs.readFileSync(SCHEMA_SQL_PATH, 'utf-8'));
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

// ── Query helpers ────────────────────────────────────────────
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

// Runs fn(conn) in a single transaction: commits if it resolves,
// rolls back if it throws. Use for multi-step writes (e.g. orders).
async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function closeDatabase() {
  if (pool) await pool.end();
}

module.exports = { initDatabase, closeDatabase, getAll, getOne, runQuery, insertAndGetId, withTransaction, config };
