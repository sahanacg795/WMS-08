// ====================================================================
// E1 <-> E2 interface (Sprint 1 section 4.12)
//   E1 -> E2: product / bin / batch master data for validation
//   E2 -> E1: confirmed ledger entry triggers the balance update
// E2 calls these inside its own MySQL transaction (`conn`), so the balance
// and bin-fill updates commit or roll back together with the ledger row.
// Nothing else may write stock_balance or bins.current_fill.
// ====================================================================
const { getOne, runQuery } = require('../../db/init');

const getProductRef = (conn, productId) =>
  getOne('SELECT product_id, sku, name, storage_type, is_perishable FROM products WHERE product_id = ?', [productId], conn);

const getBatchRef = (conn, batchId) =>
  getOne(
    `SELECT batch_id, product_id, batch_number, bin_id, expiry_date,
            (expiry_date IS NOT NULL AND expiry_date < CURDATE()) AS is_expired
     FROM batches WHERE batch_id = ?`,
    [batchId],
    conn
  );

// Row lock on the bin (capacity / fill check)
const getBinForUpdate = (conn, binId) =>
  getOne('SELECT bin_id, location_code, storage_type, capacity, current_fill FROM bins WHERE bin_id = ? FOR UPDATE', [binId], conn);

// Row lock on the (product, bin) balance; creates the row at 0 if missing
async function lockBalance(conn, productId, binId) {
  await runQuery('INSERT IGNORE INTO stock_balance (product_id, bin_id, available_qty, reserved_qty) VALUES (?, ?, 0, 0)', [productId, binId], conn);
  return getOne('SELECT available_qty, reserved_qty FROM stock_balance WHERE product_id = ? AND bin_id = ? FOR UPDATE', [productId, binId], conn);
}

async function applyBalanceChange(conn, productId, binId, delta) {
  await runQuery('UPDATE stock_balance SET available_qty = available_qty + ? WHERE product_id = ? AND bin_id = ?', [delta, productId, binId], conn);
  const row = await getOne('SELECT available_qty FROM stock_balance WHERE product_id = ? AND bin_id = ?', [productId, binId], conn);
  return row.available_qty;
}

const adjustBinFill = (conn, binId, delta) =>
  runQuery('UPDATE bins SET current_fill = current_fill + ? WHERE bin_id = ?', [delta, binId], conn);

async function getBatchStockInBin(conn, batchId, binId) {
  const row = await getOne('SELECT COALESCE(SUM(quantity), 0) AS qty FROM stock_ledger WHERE batch_id = ? AND bin_id = ?', [batchId, binId], conn);
  return Number(row.qty);
}

module.exports = { getProductRef, getBatchRef, getBinForUpdate, lockBalance, applyBalanceChange, adjustBinFill, getBatchStockInBin };
