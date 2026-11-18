// ====================================================================
// E1 - Stock views (FR3) and FEFO batch selection (FR6, Sprint 1 4.18)
// ====================================================================
const { getAll, getOne } = require('../../db/init');
const { HttpError } = require('../../core/errors');
const { isPositiveInt } = require('./constants');

// FEFO order: earliest expiry first; non-expiring batches last;
// ties broken FIFO by manufacture date, then batch id.
const FEFO_ORDER = 'v.expiry_date IS NULL, v.expiry_date ASC, v.manufacture_date IS NULL, v.manufacture_date ASC, v.batch_id ASC';

async function batchStock(productId, binId) {
  let sql = `
    SELECT v.batch_id, v.batch_number, v.bin_id, bn.location_code, CAST(v.qty AS SIGNED) AS qty,
           v.manufacture_date, v.expiry_date, DATEDIFF(v.expiry_date, CURDATE()) AS days_to_expiry,
           (v.expiry_date IS NOT NULL AND v.expiry_date < CURDATE()) AS is_expired
    FROM v_batch_stock v JOIN bins bn ON bn.bin_id = v.bin_id
    WHERE v.product_id = ? AND v.qty > 0`;
  const params = [productId];
  if (binId) { sql += ' AND v.bin_id = ?'; params.push(binId); }
  return getAll(`${sql} ORDER BY ${FEFO_ORDER}`, params);
}

async function requireProduct(productId) {
  if (!isPositiveInt(productId)) throw new HttpError(400, 'product_id is required');
  const product = await getOne('SELECT product_id, sku, name, unit FROM products WHERE product_id = ?', [Number(productId)]);
  if (!product) throw new HttpError(404, 'Product not found');
  return product;
}

// GET /api/stock/availability?product_id=&bin_id=  (Sprint 1 API 4.19)
async function availability({ product_id, bin_id } = {}) {
  const product = await requireProduct(product_id);
  const binId = bin_id ? Number(bin_id) : null;
  const bal = await getOne(
    `SELECT CAST(COALESCE(SUM(available_qty), 0) AS SIGNED) AS available_qty,
            CAST(COALESCE(SUM(reserved_qty), 0) AS SIGNED) AS reserved_qty
     FROM stock_balance WHERE product_id = ?${binId ? ' AND bin_id = ?' : ''}`,
    binId ? [product.product_id, binId] : [product.product_id]
  );
  const batches = await batchStock(product.product_id, binId);
  return {
    product_id: product.product_id,
    sku: product.sku,
    bin_id: binId,
    available_qty: bal.available_qty,
    reserved_qty: bal.reserved_qty,
    sellable_qty: batches.filter((b) => !b.is_expired).reduce((s, b) => s + b.qty, 0),
    batches,
  };
}

// FEFO allocation - greedy over batches sorted by expiry (O(n log n) sort in
// MySQL + O(n) scan). Expired batches are skipped, never allocated.
// Returns the pick plan E3 will turn into a pick list.
async function fefoAllocate({ product_id, quantity } = {}) {
  const product = await requireProduct(product_id);
  if (!isPositiveInt(quantity)) throw new HttpError(400, 'quantity must be a positive whole number');
  const wanted = Number(quantity);

  const batches = await batchStock(product.product_id, null);
  const picks = [];
  const skippedExpired = [];
  let remaining = wanted;
  for (const b of batches) {
    if (b.is_expired) { skippedExpired.push({ batch_id: b.batch_id, batch_number: b.batch_number, qty: b.qty, expiry_date: b.expiry_date }); continue; }
    if (remaining === 0) break;
    const take = Math.min(b.qty, remaining);
    picks.push({ batch_id: b.batch_id, batch_number: b.batch_number, bin_id: b.bin_id, location_code: b.location_code, qty: take, expiry_date: b.expiry_date });
    remaining -= take;
  }
  return {
    product_id: product.product_id,
    sku: product.sku,
    requested: wanted,
    allocated: wanted - remaining,
    shortfall: remaining,
    fully_available: remaining === 0,
    picks,
    skipped_expired: skippedExpired,
  };
}

module.exports = { availability, fefoAllocate, FEFO_ORDER };
