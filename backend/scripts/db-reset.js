#!/usr/bin/env node
// Drops and recreates the WMS database, then reloads schema + seed.
//   npm run db:reset            (asks for confirmation)
//   npm run db:reset -- --yes   (no prompt; used by the test suite)
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mysql = require('mysql2/promise');
const readline = require('readline');
const db = require('../db/init');

async function confirm(question) {
  if (process.argv.includes('--yes')) return true;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((r) => rl.question(question, r));
  rl.close();
  return /^y(es)?$/i.test(answer.trim());
}

(async () => {
  const { host, port, user, password, database } = db.config;
  if (!(await confirm(`Drop and rebuild database "${database}" on ${host}:${port}? All its data is deleted. [y/N] `))) {
    console.log('Cancelled.');
    return;
  }
  const conn = await mysql.createConnection({ host, port, user, password });
  await conn.query(`DROP DATABASE IF EXISTS \`${database}\``);
  await conn.end();
  await db.initDatabase();
  await db.closeDatabase();
  console.log(`Database "${database}" rebuilt.`);
})().catch((err) => {
  console.error('db:reset failed:', err.code || '', err.sqlMessage || err.message);
  process.exit(1);
});
