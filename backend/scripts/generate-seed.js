#!/usr/bin/env node
// Generates database/data.sql from the seed definition below.
//   node scripts/generate-seed.js
// Opening stock is written as STOCK_IN ledger rows; stock_balance and
// bins.current_fill are computed from those rows, so the seed obeys the
// same ledger-first rule as the running system.
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const OUT = path.join(__dirname, '..', '..', 'database', 'data.sql');

const users = [
  ['admin', 'Admin', 'ADMIN'],
  ['manager', 'Manager', 'MANAGER'],
  ['receiving', 'Receiving Staff', 'RECEIVING'],
  ['warehouse', 'Warehouse Staff', 'WAREHOUSE'],
  ['order', 'Order Staff', 'ORDER'],
  ['dispatch', 'Dispatch Staff', 'DISPATCH'],
];

const categories = [
  ['Staples & Grains', 'Rice, wheat atta, jowar, rava, sugar & salt'],
  ['Pulses & Spices', 'Tur, moong & chana dal, Byadgi chilli, turmeric & masalas'],
  ['Edible Oils & Ghee', 'Groundnut, sunflower & mustard oil, ghee'],
  ['Dairy & Eggs', 'Milk, curd, paneer, butter & eggs (chilled)'],
  ['Fruits & Vegetables', 'Fresh produce from Hubballi APMC (perishable)'],
  ['Beverages', 'Tea, coffee, juices & packaged water'],
  ['Packaged Foods & Snacks', 'Biscuits, namkeen, noodles, ready-to-eat'],
  ['Frozen Foods', 'Frozen peas, sweet corn & frozen snacks'],
];

// FR4 receiving: suppliers [name, contact]
const suppliers = [
  ['Hubballi APMC Traders', 'apmc-traders@example.in'],
  ['Dharwad Dairy Co-operative', 'dairy-coop@example.in'],
  ['Karnataka Foods Distributors', 'kfd@example.in'],
];

// [location_code, zone_name, storage_type, capacity]
const bins = [
  ['DRY-A-01', 'Dry Store A - Bay 1', 'AMBIENT', 500], ['DRY-A-02', 'Dry Store A - Bay 2', 'AMBIENT', 500],
  ['DRY-A-03', 'Dry Store A - Bay 3', 'AMBIENT', 500], ['DRY-A-04', 'Dry Store A - Bay 4', 'AMBIENT', 500],
  ['DRY-A-05', 'Dry Store A - Bay 5 (spare)', 'AMBIENT', 500],
  ['DRY-B-01', 'Dry Store B - Bay 1', 'AMBIENT', 500], ['DRY-B-02', 'Dry Store B - Bay 2', 'AMBIENT', 500],
  ['DRY-B-03', 'Dry Store B - Bay 3', 'AMBIENT', 500], ['DRY-B-04', 'Dry Store B - Bay 4', 'AMBIENT', 500],
  ['DRY-C-01', 'Dry Store C - Bay 1', 'AMBIENT', 600], ['DRY-C-02', 'Dry Store C - Bay 2', 'AMBIENT', 600],
  ['DRY-C-03', 'Dry Store C - Bay 3', 'AMBIENT', 600],
  ['DRY-D-01', 'Dry Store D - Bay 1', 'AMBIENT', 400], ['DRY-D-02', 'Dry Store D - Bay 2', 'AMBIENT', 400],
  ['DRY-D-03', 'Dry Store D - Bay 3', 'AMBIENT', 400],
  ['DRY-E-01', 'Dry Store E - Bay 1', 'AMBIENT', 300], ['DRY-E-02', 'Dry Store E - Bay 2', 'AMBIENT', 300],
  ['COLD-R1', 'Cold Room - Rack 1', 'CHILLED', 1000], ['COLD-R2', 'Cold Room - Rack 2', 'CHILLED', 1000],
  ['COLD-R3', 'Cold Room - Rack 3', 'CHILLED', 1000], ['COLD-R4', 'Cold Room - Rack 4', 'CHILLED', 1000],
  ['COLD-R5', 'Cold Room - Rack 5', 'CHILLED', 1000], ['COLD-R6', 'Cold Room - Rack 6', 'CHILLED', 1000],
  ['COLD-R7', 'Cold Room - Rack 7', 'CHILLED', 1000], ['COLD-R8', 'Cold Room - Rack 8 (spare)', 'CHILLED', 1000],
  ['FRZ-R1', 'Freezer - Rack 1', 'FROZEN', 300], ['FRZ-R2', 'Freezer - Rack 2', 'FROZEN', 300],
  ['FRZ-R3', 'Freezer - Rack 3 (spare)', 'FROZEN', 300],
];

// sku, name, description, category#, unit, price, reorder, perishable, storage, bin, batches[[number, expiryDays|null, qty]]
const products = [
  ['GRO-STA-001', 'Sona Masoori Rice', 'Raw rice, 25 kg bag', 1, 'bag', 1450, 40, 0, 'AMBIENT', 'DRY-A-01', [['B-RICE-1102', 300, 140]]],
  ['GRO-STA-002', 'Wheat Atta', 'Whole wheat flour, 10 kg bag', 1, 'bag', 420, 30, 0, 'AMBIENT', 'DRY-A-02', [['B-ATTA-0911', 75, 95]]],
  ['GRO-STA-003', 'Jowar Grain', 'Local sorghum, sun-dried, 25 kg bag', 1, 'bag', 980, 25, 0, 'AMBIENT', 'DRY-A-03', [['B-JOW-0822', 180, 22]]],
  ['GRO-STA-004', 'Sugar', 'Refined sugar, 50 kg bag', 1, 'bag', 2150, 15, 0, 'AMBIENT', 'DRY-A-04', [['B-SUG-1015', null, 60]]],
  ['GRO-PUL-001', 'Tur Dal', 'Polished pigeon pea, 25 kg bag', 2, 'bag', 3600, 20, 0, 'AMBIENT', 'DRY-B-01', [['B-TUR-1020', 240, 75]]],
  ['GRO-PUL-002', 'Moong Dal', 'Split yellow moong, 25 kg bag', 2, 'bag', 3250, 15, 0, 'AMBIENT', 'DRY-B-02', []],
  ['GRO-PUL-003', 'Byadgi Chilli Powder', 'Byadgi variety, 1 kg pack', 2, 'pack', 320, 50, 0, 'AMBIENT', 'DRY-B-03', [['B-CHP-1101', 150, 210]]],
  ['GRO-PUL-004', 'Turmeric Powder', '500 g pack', 2, 'pack', 95, 50, 0, 'AMBIENT', 'DRY-B-04', [['B-TRM-1005', 220, 180]]],
  ['GRO-OIL-001', 'Groundnut Oil', 'Filtered, 15 L tin', 3, 'tin', 2350, 25, 0, 'AMBIENT', 'DRY-C-01', [['B-GNO-1012', 160, 85]]],
  ['GRO-OIL-002', 'Sunflower Oil', 'Refined, 1 L pouch', 3, 'pouch', 145, 100, 0, 'AMBIENT', 'DRY-C-02', [['B-SFO-1018', 170, 420]]],
  ['GRO-OIL-003', 'Cow Ghee', '1 L jar', 3, 'jar', 610, 20, 0, 'AMBIENT', 'DRY-C-03', [['B-GHE-0925', 25, 48]]],
  ['GRO-DAI-001', 'Toned Milk 500 ml', 'Pasteurised toned milk, 500 ml pouch', 4, 'pouch', 26, 100, 1, 'CHILLED', 'COLD-R1',
    [['B-MLK-1116A', 1, 300], ['B-MLK-1117B', 3, 400]]],
  ['GRO-DAI-002', 'Curd 400 g', 'Set curd cup', 4, 'cup', 35, 60, 1, 'CHILLED', 'COLD-R2',
    [['B-CRD-1115', -1, 150], ['B-CRD-1118', 6, 80]]],
  ['GRO-DAI-003', 'Paneer 200 g', 'Fresh paneer block', 4, 'pack', 90, 30, 1, 'CHILLED', 'COLD-R3', [['B-PNR-1114', 5, 40]]],
  ['GRO-DAI-004', 'Eggs (Tray of 30)', 'Farm eggs', 4, 'tray', 195, 20, 1, 'CHILLED', 'COLD-R4', [['B-EGG-1113', 12, 12]]],
  ['GRO-FNV-001', 'Onion', 'Hubballi APMC, graded, per kg', 5, 'kg', 32, 300, 1, 'CHILLED', 'COLD-R5', [['B-ONI-1116', 20, 900]]],
  ['GRO-FNV-002', 'Tomato', 'Hybrid, per kg', 5, 'kg', 28, 200, 1, 'CHILLED', 'COLD-R6', [['B-TOM-1117', 4, 180]]],
  ['GRO-FNV-003', 'Banana (Yelakki)', 'Per dozen', 5, 'dozen', 60, 50, 1, 'CHILLED', 'COLD-R7', [['B-BAN-1116', 3, 120]]],
  ['GRO-BEV-001', 'Tea Powder', 'CTC dust, 1 kg pack', 6, 'pack', 480, 40, 0, 'AMBIENT', 'DRY-D-01', [['B-TEA-1001', 330, 130]]],
  ['GRO-BEV-002', 'Filter Coffee Powder', 'Coffee-chicory blend, 500 g', 6, 'pack', 290, 30, 0, 'AMBIENT', 'DRY-D-02', [['B-COF-1008', 120, 90]]],
  ['GRO-BEV-003', 'Packaged Drinking Water', '1 L bottle, case of 12', 6, 'box', 180, 80, 0, 'AMBIENT', 'DRY-D-03', [['B-WTR-1110', 170, 260]]],
  ['GRO-PKF-001', 'Glucose Biscuits', 'Carton of 48 packs', 7, 'box', 480, 25, 0, 'AMBIENT', 'DRY-E-01', [['B-BIS-1020', 110, 70]]],
  ['GRO-PKF-002', 'Instant Noodles', 'Carton of 96 packs', 7, 'box', 1150, 15, 0, 'AMBIENT', 'DRY-E-02', [['B-NDL-1012', 190, 38]]],
  ['GRO-FRZ-001', 'Frozen Green Peas', '1 kg pack', 8, 'pack', 160, 40, 1, 'FROZEN', 'FRZ-R1', [['B-PEA-1030', 260, 110]]],
  ['GRO-FRZ-002', 'Frozen Sweet Corn', '1 kg pack', 8, 'pack', 175, 30, 1, 'FROZEN', 'FRZ-R2', [['B-CRN-1028', 250, 65]]],
];

const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const day = (n) => (n === null ? 'NULL' : n >= 0 ? `DATE_ADD(CURDATE(), INTERVAL ${n} DAY)` : `DATE_SUB(CURDATE(), INTERVAL ${-n} DAY)`);

const lines = [];
lines.push(`-- ====================================================================
-- Hubballi Grocery WMS - MySQL Seed Data (GENERATED - do not edit by hand)
-- Source: backend/scripts/generate-seed.js   Regenerate: npm run seed:generate
-- Opening stock is loaded as STOCK_IN ledger rows (reference_type OPENING);
-- stock_balance and bins.current_fill are derived from those rows.
-- Expiry dates are relative to the seeding day.
-- Demo logins: <username> / <username>123 for admin, manager, receiving,
-- warehouse, order, dispatch.
-- ====================================================================
`);

lines.push('-- 1. Users (bcrypt password hashes)');
lines.push('INSERT INTO users (user_id, username, email, password_hash, role, full_name) VALUES');
lines.push(users.map(([u, name, role], i) =>
  `(${i + 1}, ${q(u)}, ${q(`${u}@hubballiwms.in`)}, ${q(bcrypt.hashSync(`${u}123`, 10))}, ${q(role)}, ${q(name)})`).join(',\n') + ';\n');

lines.push('-- 2. Categories');
lines.push('INSERT INTO categories (category_id, name, description) VALUES');
lines.push(categories.map(([n, d], i) => `(${i + 1}, ${q(n)}, ${q(d)})`).join(',\n') + ';\n');

const binId = new Map(bins.map((b, i) => [b[0], i + 1]));
const fill = new Map();
const balances = [];
const batchRows = [];
const ledgerRows = [];
let batchId = 0;
let ledgerId = 0;
const receivingUser = users.findIndex((u) => u[2] === 'RECEIVING') + 1;

products.forEach((p, pi) => {
  const [, , , , , , , perishable, , bin, batches] = p;
  const b = binId.get(bin);
  let running = 0;
  for (const [num, exp, qty] of batches) {
    batchId += 1;
    ledgerId += 1;
    running += qty;
    const mfg = exp === null ? -30 : perishable ? Math.min(-1, exp - 7) : -20;
    batchRows.push(`(${batchId}, ${pi + 1}, ${q(num)}, ${day(mfg)}, ${day(exp)}, ${b})`);
    ledgerRows.push(`(${ledgerId}, ${pi + 1}, ${b}, ${batchId}, 'STOCK_IN', ${qty}, ${running}, 'OPENING', ${q(num)}, 'Opening stock', ${q(`seed-opening-${batchId}`)}, ${receivingUser})`);
  }
  if (batches.length) {
    balances.push(`(${pi + 1}, ${b}, ${running}, 0)`);
    fill.set(b, (fill.get(b) || 0) + running);
  }
});

lines.push('-- 2b. Suppliers (FR4 receiving)');
lines.push('INSERT INTO suppliers (supplier_id, name, contact) VALUES');
lines.push(suppliers.map(([n, c], i) => `(${i + 1}, ${q(n)}, ${q(c)})`).join(',\n') + ';\n');

lines.push('-- 3. Bins (current_fill derived from the opening ledger rows below)');
lines.push('INSERT INTO bins (bin_id, location_code, zone_name, storage_type, capacity, current_fill) VALUES');
lines.push(bins.map(([code, zone, st, cap], i) => {
  const f = fill.get(i + 1) || 0;
  if (f > cap) throw new Error(`Seed bin ${code} over capacity: ${f} > ${cap}`);
  return `(${i + 1}, ${q(code)}, ${q(zone)}, ${q(st)}, ${cap}, ${f})`;
}).join(',\n') + ';\n');

lines.push('-- 4. Products (master data only - no stock quantity)');
lines.push('INSERT INTO products (product_id, sku, name, description, category_id, unit, price, reorder_level, is_perishable, storage_type) VALUES');
lines.push(products.map(([sku, name, desc, cat, unit, price, ro, per, st, bin], i) => {
  const binType = bins[binId.get(bin) - 1][2];
  if (binType !== st) throw new Error(`Seed ${sku}: ${st} product in ${binType} bin ${bin}`);
  return `(${i + 1}, ${q(sku)}, ${q(name)}, ${q(desc)}, ${cat}, ${q(unit)}, ${price.toFixed(2)}, ${ro}, ${per}, ${q(st)})`;
}).join(',\n') + ';\n');

lines.push('-- 5. Batches');
lines.push('INSERT INTO batches (batch_id, product_id, batch_number, manufacture_date, expiry_date, bin_id) VALUES');
lines.push(batchRows.join(',\n') + ';\n');

lines.push('-- 6. Opening stock ledger (STOCK_IN)');
lines.push('INSERT INTO stock_ledger (ledger_id, product_id, bin_id, batch_id, transaction_type, quantity, balance_after, reference_type, reference_id, reason, idempotency_key, user_id) VALUES');
lines.push(ledgerRows.join(',\n') + ';\n');

lines.push('-- 7. Stock balance (sum of ledger rows per product + bin)');
lines.push('INSERT INTO stock_balance (product_id, bin_id, available_qty, reserved_qty) VALUES');
lines.push(balances.join(',\n') + ';');

fs.writeFileSync(OUT, lines.join('\n') + '\n');
console.log(`Wrote ${OUT}: ${users.length} users, ${categories.length} categories, ${suppliers.length} suppliers, ${bins.length} bins, ${products.length} products, ${batchRows.length} batches, ${ledgerRows.length} ledger rows`);
