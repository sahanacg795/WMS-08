const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'warehouse.db');

// SQL script paths
const SCHEMA_SQL_PATH = path.join(__dirname, '..', '..', 'database', 'schema.sql');
const DATA_SQL_PATH = path.join(__dirname, '..', '..', 'database', 'data.sql');

let db = null;

async function initDatabase() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const SQL = await initSqlJs();

  // Load existing DB or create new one
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
    console.log('  📂  Loaded existing database from ./data/warehouse.db');
  } else {
    db = new SQL.Database();
    console.log('  🆕  Created new database');
  }

  // Enable foreign keys
  db.run('PRAGMA foreign_keys = ON');

  // 1. Run schema.sql to ensure tables exist
  if (fs.existsSync(SCHEMA_SQL_PATH)) {
    const schemaSql = fs.readFileSync(SCHEMA_SQL_PATH, 'utf-8');
    db.run(schemaSql);
  }

  // 2. Check if data needs to be seeded from data.sql
  const result = db.exec('SELECT COUNT(*) AS cnt FROM categories');
  const count = result[0]?.values[0]?.[0] || 0;
  
  let userCount = 0;
  try {
    const userRes = db.exec('SELECT COUNT(*) AS cnt FROM users');
    userCount = userRes[0]?.values[0]?.[0] || 0;
  } catch (e) {
    userCount = 0;
  }

  if ((count === 0 || userCount === 0) && fs.existsSync(DATA_SQL_PATH)) {
    console.log('  🌱  Seeding database from database/data.sql...');
    const dataSql = fs.readFileSync(DATA_SQL_PATH, 'utf-8');
    db.run(dataSql);
    console.log('  ✅  Seeded users, categories & products from data.sql');
  }

  // Persist to disk
  save();

  return db;
}

// ── Helpers ──────────────────────────────────────────────────
function runQuery(sql, params = []) {
  return db.run(sql, params);
}

function getAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function getOne(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  let row = null;
  if (stmt.step()) {
    row = stmt.getAsObject();
  }
  stmt.free();
  return row;
}

function insertAndGetId(sql, params = []) {
  db.run(sql, params);
  const result = db.exec('SELECT last_insert_rowid() AS id');
  return result[0]?.values[0]?.[0];
}

function save() {
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
}

module.exports = { initDatabase, getAll, getOne, runQuery, insertAndGetId, save };
