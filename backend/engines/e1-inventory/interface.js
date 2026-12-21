// ====================================================================
// E1 <-> E2 / E3 interface (Sprint 1 section 4.12)
//   E1 -> E2: product / bin / batch master data for validation
//   E2 -> E1: confirmed ledger entry triggers the balance update
// E2 calls these inside its own MySQL transaction (`conn`), so the balance
// and bin-fill updates commit or roll back together with the ledger row.
// Nothing else may write stock_balance or bins.current_fill.
// ====================================================================
const { getAll, getOne, runQuery } = require('../../db/init');
const { FEFO_ORDER } = require('./constants');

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

// Batch quantity in a bin, read as a LOCKING read (mentor feedback items 1
// and 23): a plain SELECT is a consistent (snapshot) read, so the value that
// guards a stock-out could in principle be stale by the time the ledger row
// is written. FOR UPDATE locks the batch's ledger rows in this bin (index
// idx_ledger_batch) and returns the latest committed sum, so the check and
// the write happen under the same locks. E2 already holds the bin row lock
// (bins -> stock_balance -> batch rows, ascending bin_id), so this adds no
// new lock-order edge.
async function getBatchStockInBin(conn, batchId, binId) {
  const row = await getOne('SELECT COALESCE(SUM(quantity), 0) AS qty FROM stock_ledger WHERE batch_id = ? AND bin_id = ? FOR UPDATE', [batchId, binId], conn);
  return Number(row.qty);
}

// Reservations (E3 pick lists)
// Reserved stock stays physically in the bin (available_qty) but is promised
// to an order. stock_balance.reserved_qty is the per-bin total and
// batch_reservations the per-batch detail; both move together here only.
async function getBatchReserved(conn, batchId, binId) {
  // Locking read too: the reserved amount guards the stock-out below it.
  const row = await getOne('SELECT reserved_qty FROM batch_reservations WHERE batch_id = ? AND bin_id = ? FOR UPDATE', [batchId, binId], conn);
  return row ? row.reserved_qty : 0;
}

async function changeReservation(conn, productId, batchId, binId, delta) {
  if (delta > 0) {
    await runQuery(
      `INSERT INTO batch_reservations (batch_id, bin_id, reserved_qty) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE reserved_qty = reserved_qty + VALUES(reserved_qty)`,
      [batchId, binId, delta], conn);
  } else {
    // A plain UPDATE: an INSERT ... ON DUPLICATE KEY with a negative value is
    // rejected by CHECK (reserved_qty >= 0) before the UPDATE branch runs
    // (defect found by TC-E3-08 on first run).
    const res = await runQuery('UPDATE batch_reservations SET reserved_qty = reserved_qty + ? WHERE batch_id = ? AND bin_id = ?',
      [delta, batchId, binId], conn);
    if (res.affectedRows !== 1) throw new Error(`No reservation to release on batch ${batchId} bin ${binId}`);
  }
  await runQuery('UPDATE stock_balance SET reserved_qty = reserved_qty + ? WHERE product_id = ? AND bin_id = ?', [delta, productId, binId], conn);
}

// Locks the product's bins and stock_balance rows and returns its batches
// with FREE stock (on hand minus reserved), in FEFO order, skipping expired
// batches. Used by E3 to allocate an order line; the caller reserves inside
// the same transaction.
// Lock order matters: E2 locks bins -> stock_balance (ascending bin_id), so
// this must too. Locking stock_balance first deadlocked against E2 stock-outs,
// because the pick_lists insert then waits for a shared FK lock on the bin
// row that E2 holds (defect found by TC-SYS-02; see docs/defect-log.md).
async function lockFreeBatchesFEFO(conn, productId) {
  const binIds = (await getAll('SELECT bin_id FROM stock_balance WHERE product_id = ? ORDER BY bin_id', [productId], conn)).map((r) => r.bin_id);
  if (binIds.length) {
    const marks = binIds.map(() => '?').join(',');
    await conn.query(`SELECT bin_id FROM bins WHERE bin_id IN (${marks}) ORDER BY bin_id FOR UPDATE`, binIds);
    await conn.query(`SELECT bin_id FROM stock_balance WHERE product_id = ? AND bin_id IN (${marks}) ORDER BY bin_id FOR UPDATE`, [productId, ...binIds]);
  }
  return getAll(
    `SELECT v.batch_id, v.batch_number, v.bin_id, bn.location_code, v.expiry_date,
            CAST(v.qty - COALESCE(r.reserved_qty, 0) AS SIGNED) AS free_qty
     FROM v_batch_stock v
     JOIN bins bn ON bn.bin_id = v.bin_id
     LEFT JOIN batch_reservations r ON r.batch_id = v.batch_id AND r.bin_id = v.bin_id
     WHERE v.product_id = ? AND v.qty - COALESCE(r.reserved_qty, 0) > 0
       AND (v.expiry_date IS NULL OR v.expiry_date >= CURDATE())
     ORDER BY ${FEFO_ORDER}`,
    [productId], conn);
}

module.exports = {
  getProductRef, getBatchRef, getBinForUpdate, lockBalance, applyBalanceChange, adjustBinFill, getBatchStockInBin,
  getBatchReserved, changeReservation, lockFreeBatchesFEFO,
};
