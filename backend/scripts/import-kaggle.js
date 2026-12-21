#!/usr/bin/env node
// ====================================================================
// Builds database/data.sql (the demo / runtime data) from the Kaggle
// "Grocery Inventory and Sales Dataset" instead of hand-written dummy rows.
//   Source: https://www.kaggle.com/datasets/salahuddinahmedshuvo/grocery-inventory-and-sales-dataset
//   1. Download the dataset from Kaggle and put the CSV in database/kaggle/
//   2. npm run seed:kaggle --prefix backend        (or: --file <path.csv>)
//   3. npm run db:reset --prefix backend           (reload the working DB)
//
// Columns used: Product_ID, Product_Name, Catagory/Category, Supplier_Name,
// Date_Received, Expiration_Date, Stock_Quantity, Reorder_Level, Unit_Price,
// Status. Mapping decisions (documented, deterministic):
//   * SKU          = KG-<Product_ID>; name, category, supplier as in the CSV
//   * storage type = from the category (dairy / fruit & veg / bakery ->
//                    CHILLED, seafood / meat / frozen -> FROZEN, rest AMBIENT);
//                    perishable when the category is not shelf-stable
//   * price        = Unit_Price (USD in the dataset) x USD_TO_INR, in rupees
//   * one batch per row, batch number KG-B-<row>; Stock_Quantity becomes an
//     opening STOCK_IN ledger row (Discontinued rows get the product only)
//   * dates        = the dataset's Date_Received and Expiration_Date are drawn
//                    independently over the same year (about half the rows
//                    "expire" before they were received), so each column is
//                    shifted by its own constant: received dates so the latest
//                    receipt is today (all receipts in the past), expiry dates
//                    so EXPIRED_SHARE of batches are already expired (expiry
//                    alerts and write-offs have real cases) and the rest expire
//                    over the coming months, in the dataset's own order.
//                    manufacture_date = the shifted receipt, or NULL when that
//                    is after the batch's expiry
//   * cleaning     = a blank or minority category is replaced by the most
//                    common category for the same Product_Name (e.g. Cauliflower
//                    under Grains & Pulses), and a Unit_Price more than 5x the
//                    median for that Product_Name is replaced by that median
//                    (e.g. Banana $98.43); every change is printed
//   * bins         = generated per storage type and filled first-fit to 70%; the CSV's
//                    Warehouse_Location is a street address, not a bin, so it is
//                    kept in the product description only
// ====================================================================
const fs = require('fs');
const path = require('path');
const { buildSeedSql } = require('./seed-sql');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'database', 'data.sql');
const USD_TO_INR = Number(process.env.USD_TO_INR) || 84;
const BIN_CAPACITY = { AMBIENT: 500, CHILLED: 1000, FROZEN: 300 };
const BIN_PREFIX = { AMBIENT: 'DRY', CHILLED: 'COLD', FROZEN: 'FRZ' };
const ZONE = { AMBIENT: 'Dry Store', CHILLED: 'Cold Room', FROZEN: 'Freezer' };
const SPARE_BINS = 2; // empty bins per storage type for transfers / put-away
const FILL_TARGET = 0.7;
const EXPIRED_SHARE = Number(process.env.KAGGLE_EXPIRED_SHARE) || 0.1;

// ---- CSV (RFC 4180: quoted fields, "" escapes, CRLF) ----
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); if (row.some((f) => f.trim() !== '')) rows.push(row); }
  const head = rows.shift().map((h) => h.replace(/^\uFEFF/, '').trim());
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}

function findCsv() {
  const i = process.argv.indexOf('--file');
  if (i > 0) return path.resolve(process.argv[i + 1]);
  const dir = path.join(ROOT, 'database', 'kaggle');
  const csv = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.csv')).sort() : [];
  if (!csv.length) {
    console.error(`No CSV found in ${dir}.\nDownload the Kaggle "Grocery Inventory and Sales Dataset" and put the CSV there, or pass --file <path>.`);
    process.exit(1);
  }
  return path.join(dir, csv[0]);
}

// Dates in the dataset are M/D/YYYY (Kaggle export); ISO is accepted too.
function parseDate(s) {
  if (!s) return null;
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return Date.UTC(+m[3], +m[1] - 1, +m[2]);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return null;
}
const DAY = 86400000;
const money = (s) => Number(String(s).replace(/[^0-9.]/g, '')) || 0;
const int = (s) => Math.max(0, Math.round(Number(String(s).replace(/[^0-9.-]/g, '')) || 0));

function storageFor(category) {
  const c = category.toLowerCase();
  if (/seafood|meat|fish|frozen|poultry/.test(c)) return 'FROZEN';
  if (/dairy|fruit|vegetable|bakery|produce|egg/.test(c)) return 'CHILLED';
  return 'AMBIENT';
}
const isPerishable = (category, storage) => storage !== 'AMBIENT' || /bakery/.test(category.toLowerCase());
function unitFor(name, category) {
  const n = `${name} ${category}`.toLowerCase();
  if (/oil|milk|juice|water|vinegar/.test(n)) return 'L';
  if (/rice|flour|sugar|dal|lentil|bean|pulse|grain|fruit|vegetable|meat|fish|seafood/.test(n)) return 'kg';
  if (/egg/.test(n)) return 'tray';
  return 'pcs';
}

function main() {
  const file = findCsv();
  const rows = parseCsv(fs.readFileSync(file, 'utf-8'));
  const col = (r, ...names) => { for (const n of names) if (r[n] !== undefined && r[n] !== '') return r[n]; return ''; };
  const need = ['Product_Name', 'Stock_Quantity', 'Expiration_Date', 'Unit_Price'];
  const missing = need.filter((n) => rows.length && rows[0][n] === undefined);
  if (missing.length) { console.error(`CSV is missing columns: ${missing.join(', ')} (got: ${Object.keys(rows[0] || {}).join(', ')})`); process.exit(1); }

  // Dates: each column anchored separately (see header)
  const received = rows.map((r) => parseDate(col(r, 'Date_Received'))).filter(Boolean);
  const expiries = rows.map((r) => parseDate(col(r, 'Expiration_Date'))).filter(Boolean).sort((a, b) => a - b);
  const recAnchor = received.length ? Math.max(...received) : Date.now();
  const expAnchor = expiries.length ? expiries[Math.floor(expiries.length * EXPIRED_SHARE)] : Date.now();
  const relRec = (t) => (t === null ? null : Math.round((t - recAnchor) / DAY)); // days relative to today
  const relExp = (t) => (t === null ? null : Math.round((t - expAnchor) / DAY));

  // Cleaning: majority category and median price per product name
  const fixes = [];
  const byName = new Map();
  for (const r of rows) {
    const n = col(r, 'Product_Name');
    if (!byName.has(n)) byName.set(n, { cats: new Map(), prices: [] });
    const g = byName.get(n);
    const c = col(r, 'Catagory', 'Category');
    if (c) g.cats.set(c, (g.cats.get(c) || 0) + 1);
    g.prices.push(money(col(r, 'Unit_Price')));
  }
  for (const [n, g] of byName) {
    g.cat = [...g.cats.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Uncategorised';
    const ps = [...g.prices].sort((a, b) => a - b);
    g.median = ps[Math.floor((ps.length - 1) / 2)];
  }
  for (const r of rows) {
    const g = byName.get(col(r, 'Product_Name'));
    const c = col(r, 'Catagory', 'Category');
    if (c !== g.cat) { fixes.push(`${col(r, 'Product_ID')} ${col(r, 'Product_Name')}: category "${c}" -> "${g.cat}"`); r.Catagory = g.cat; r.Category = g.cat; }
    const pr = money(col(r, 'Unit_Price'));
    if (g.median > 0 && pr > 5 * g.median) { fixes.push(`${col(r, 'Product_ID')} ${col(r, 'Product_Name')}: price $${pr} -> $${g.median} (median)`); r.Unit_Price = String(g.median); }
  }

  const catNames = [...new Set(rows.map((r) => col(r, 'Catagory', 'Category') || 'Uncategorised'))].sort();
  const categories = catNames.map((n) => [n, `Imported from the Kaggle grocery inventory dataset (${rows.filter((r) => (col(r, 'Catagory', 'Category') || 'Uncategorised') === n).length} items)`]);
  const supNames = [...new Set(rows.map((r) => col(r, 'Supplier_Name')).filter(Boolean))].sort();
  const suppliers = supNames.map((n) => [n.slice(0, 150), `${n.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 60)}@supplier.example`]);

  // Bins: generated per storage type, filled first-fit
  const bins = [];
  const open = { AMBIENT: [], CHILLED: [], FROZEN: [] };
  const newBin = (st) => {
    const n = bins.filter((b) => b[2] === st).length + 1;
    const code = `${BIN_PREFIX[st]}-${String(n).padStart(3, '0')}`;
    const bin = [code, `${ZONE[st]} - Bay ${n}`, st, BIN_CAPACITY[st], 0];
    bins.push(bin); open[st].push(bin);
    return bin;
  };
  const place = (st, qty) => {
    // Opening stock fills a bin to at most FILL_TARGET, leaving room to receive
    let bin = open[st].find((b) => b[4] + qty <= Math.floor(b[3] * FILL_TARGET));
    if (!bin) bin = newBin(st);
    bin[4] += qty;
    return bin[0];
  };

  const products = [];
  const seenSku = new Set();
  let skipped = 0;
  const capped = [];
  rows.forEach((r, i) => {
    const name = col(r, 'Product_Name');
    if (!name) { skipped++; return; }
    const kid = col(r, 'Product_ID') || String(i + 1);
    let sku = `KG-${kid}`.replace(/[^A-Za-z0-9\-_]/g, '').slice(0, 50);
    while (seenSku.has(sku)) sku = `${sku.slice(0, 46)}-${i}`;
    seenSku.add(sku);
    const category = col(r, 'Catagory', 'Category') || 'Uncategorised';
    const st = storageFor(category);
    const per = isPerishable(category, st) ? 1 : 0;
    const rawQty = int(col(r, 'Stock_Quantity'));
    const qty = Math.min(rawQty, BIN_CAPACITY[st]); // one batch must fit one bin
    if (qty < rawQty) capped.push(`${name} (${rawQty} -> ${qty})`);
    const status = col(r, 'Status');
    const exp = relExp(parseDate(col(r, 'Expiration_Date')));
    const rec = relRec(parseDate(col(r, 'Date_Received')));
    const mfg = rec === null || (exp !== null && rec > exp) ? null : rec;
    const stock = qty > 0 && !/discontinued/i.test(status);
    const bin = place(st, stock ? qty : 0);
    const desc = [`Kaggle ${kid}`, col(r, 'Supplier_Name') && `supplier ${col(r, 'Supplier_Name')}`, status && `status ${status}`,
      col(r, 'Warehouse_Location') && `source location ${col(r, 'Warehouse_Location')}`].filter(Boolean).join('; ');
    products.push([sku, name.slice(0, 200), desc, catNames.indexOf(category) + 1, unitFor(name, category),
      Math.round(money(col(r, 'Unit_Price')) * USD_TO_INR * 100) / 100, int(col(r, 'Reorder_Level')), per, st, bin,
      stock ? [[`KG-B-${String(i + 1).padStart(4, '0')}`, exp, qty, mfg]] : []]);
  });
  for (const st of Object.keys(open)) for (let k = 0; k < SPARE_BINS; k++) newBin(st)[1] += ' (spare)';

  const header = `-- ====================================================================
-- Hubballi Grocery WMS - Demo data from Kaggle (GENERATED - do not edit by hand)
-- Source dataset: Kaggle "Grocery Inventory and Sales Dataset"
--   https://www.kaggle.com/datasets/salahuddinahmedshuvo/grocery-inventory-and-sales-dataset
--   file: ${path.basename(file)} (${rows.length} rows)
-- Generator: backend/scripts/import-kaggle.js   Regenerate: npm run seed:kaggle
-- Receipt dates are shifted so the latest is the seeding day; expiry dates so
-- ${Math.round(EXPIRED_SHARE * 100)}% of batches are already expired. Prices: 1 USD = ${USD_TO_INR} INR.
-- Cleaned rows (category / price outliers): ${fixes.length}; see the importer header.
-- Opening stock is loaded as STOCK_IN ledger rows (reference_type OPENING).
-- Demo logins: <username> / <username>123 for admin, manager, receiving,
-- warehouse, order, dispatch.
-- ====================================================================
`;
  const binList = bins.map(([code, zone, st, cap]) => [code, zone, st, cap]);
  const { sql, summary } = buildSeedSql({ header, categories, suppliers, bins: binList, products });
  fs.writeFileSync(OUT, sql);
  console.log(`Read ${rows.length} rows from ${file}${skipped ? ` (${skipped} without a name skipped)` : ''}`);
  console.log(`Wrote ${OUT}: ${summary}`);
  for (const f of fixes) console.log(`  cleaned: ${f}`);
  if (capped.length) console.warn(`  ${capped.length} quantities capped to one bin's capacity: ${capped.slice(0, 5).join(', ')}${capped.length > 5 ? ', ...' : ''}`);
}

main();
