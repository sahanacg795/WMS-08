// Shared builder for seed SQL files (used by generate-seed.js for the test
// fixture and import-kaggle.js for the Kaggle-based demo data).
// Opening stock is written as STOCK_IN ledger rows; stock_balance and
// bins.current_fill are computed from those rows, so every seed obeys the
// same ledger-first rule as the running system.
const bcrypt = require('bcryptjs');

const users = [
  ['admin', 'Admin', 'ADMIN'],
  ['manager', 'Manager', 'MANAGER'],
  ['receiving', 'Receiving Staff', 'RECEIVING'],
  ['warehouse', 'Warehouse Staff', 'WAREHOUSE'],
  ['order', 'Order Staff', 'ORDER'],
  ['dispatch', 'Dispatch Staff', 'DISPATCH'],
];

// products: [sku, name, description, category#, unit, price, reorder, perishable, storage, bin,
//            batches[[number, expiryDays|null, qty, mfgDays?]]]
function buildSeedSql({ header, categories, suppliers, bins, products }) {
  const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
  const day = (n) => (n === null ? 'NULL' : n >= 0 ? `DATE_ADD(CURDATE(), INTERVAL ${n} DAY)` : `DATE_SUB(CURDATE(), INTERVAL ${-n} DAY)`);

  const lines = [];
  lines.push(header);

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
    for (const [num, exp, qty, mfgDays] of batches) {
      batchId += 1;
      ledgerId += 1;
      running += qty;
      const mfg = mfgDays !== undefined ? mfgDays : exp === null ? -30 : perishable ? Math.min(-1, exp - 7) : -20;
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


  const summary = `${users.length} users, ${categories.length} categories, ${suppliers.length} suppliers, ${bins.length} bins, ${products.length} products, ${batchRows.length} batches, ${ledgerRows.length} ledger rows`;
  return { sql: lines.join('\n') + '\n', summary };
}

module.exports = { buildSeedSql, users };
