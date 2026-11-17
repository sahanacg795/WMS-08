const { getAll, getOne, insertAndGetId, runQuery, save } = require('../../db/init');
const { HttpError } = require('../../core/errors');

// ── Grocery rules ────────────────────────────────────────────
// Items expiring within this many days count as "expiring soon".
const EXPIRY_ALERT_DAYS = Number(process.env.EXPIRY_ALERT_DAYS) || 7;
const UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'pack', 'pouch', 'bag', 'box', 'tray', 'tin', 'jar', 'cup', 'dozen'];
const STORAGE_TYPES = ['AMBIENT', 'CHILLED', 'FROZEN'];

// days_to_expiry: negative = already expired, NULL = non-expiring item.
const PRODUCT_SELECT = `
  SELECT p.*, c.name AS category_name,
         CAST(julianday(p.expiry_date) - julianday(date('now')) AS INTEGER) AS days_to_expiry
  FROM products p
  LEFT JOIN categories c ON p.category_id = c.id
`;
const EXPIRED = "p.expiry_date IS NOT NULL AND p.expiry_date < date('now')";
const EXPIRING_SOON = `p.expiry_date IS NOT NULL AND p.expiry_date >= date('now')
  AND p.expiry_date <= date('now', '+${EXPIRY_ALERT_DAYS} days')`;
const EARLIEST_EXPIRY_FIRST = 'p.expiry_date IS NULL, p.expiry_date ASC';

function list({ search, category_id, expiry, storage_type } = {}) {
  let sql = `${PRODUCT_SELECT} WHERE 1=1`;
  const params = [];
  if (search) {
    sql += ' AND (p.name LIKE ? OR p.sku LIKE ? OR p.batch_no LIKE ?)';
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (category_id) {
    sql += ' AND p.category_id = ?';
    params.push(Number(category_id));
  }
  if (storage_type) {
    sql += ' AND p.storage_type = ?';
    params.push(String(storage_type).toUpperCase());
  }
  if (expiry === 'EXPIRED') sql += ` AND ${EXPIRED}`;
  if (expiry === 'SOON') sql += ` AND ${EXPIRING_SOON}`;

  sql += expiry ? ` ORDER BY ${EARLIEST_EXPIRY_FIRST}` : ' ORDER BY p.updated_at DESC';
  return getAll(sql, params);
}

function get(id) {
  const product = getOne(`${PRODUCT_SELECT} WHERE p.id = ?`, [Number(id)]);
  if (!product) throw new HttpError(404, 'Product not found');
  return product;
}

function stats() {
  const count = (where) => getOne(`SELECT COUNT(*) AS count FROM products p ${where}`)?.count || 0;
  const value = (where) =>
    getOne(`SELECT COALESCE(SUM(p.price * p.quantity), 0) AS value FROM products p ${where}`)?.value || 0;

  return {
    totalProducts: count(''),
    inStock: count('WHERE quantity > min_stock_level'),
    lowStock: count('WHERE quantity > 0 AND quantity <= min_stock_level'),
    outOfStock: count('WHERE quantity = 0'),
    totalInventoryValue: value(''),

    // Grocery: expiry & storage
    expiryAlertDays: EXPIRY_ALERT_DAYS,
    expired: count(`WHERE ${EXPIRED} AND p.quantity > 0`),
    expiringSoon: count(`WHERE ${EXPIRING_SOON} AND p.quantity > 0`),
    expiredValue: value(`WHERE ${EXPIRED}`),
    perishable: count('WHERE is_perishable = 1'),
    expiringList: getAll(`${PRODUCT_SELECT}
      WHERE p.expiry_date IS NOT NULL AND p.quantity > 0
        AND p.expiry_date <= date('now', '+${EXPIRY_ALERT_DAYS} days')
      ORDER BY p.expiry_date ASC LIMIT 6`),
    storageBreakdown: getAll(`
      SELECT storage_type, COUNT(*) AS count, COALESCE(SUM(price * quantity), 0) AS valuation
      FROM products GROUP BY storage_type ORDER BY storage_type`),

    categoryBreakdown: getAll(`
      SELECT c.id, c.name, COUNT(p.id) AS count, COALESCE(SUM(p.price * p.quantity), 0) AS valuation
      FROM categories c
      LEFT JOIN products p ON p.category_id = c.id
      GROUP BY c.id
      ORDER BY valuation DESC
    `),
    lowStockList: getAll(`${PRODUCT_SELECT} WHERE p.quantity <= p.min_stock_level ORDER BY p.quantity ASC LIMIT 6`),
    recentItems: getAll(`${PRODUCT_SELECT} ORDER BY p.updated_at DESC LIMIT 6`),
  };
}

// FEFO (First Expired, First Out): which stock to pick first for an item.
// Returns sellable rows (in stock, not expired) matching the name/SKU,
// earliest expiry first. Different batches of an item are separate SKUs.
function fefo(q) {
  if (!q) throw new HttpError(400, 'Query parameter q (item name or SKU) is required');
  return getAll(`${PRODUCT_SELECT}
    WHERE (p.name LIKE ? OR p.sku LIKE ?) AND p.quantity > 0
      AND (p.expiry_date IS NULL OR p.expiry_date >= date('now'))
    ORDER BY ${EARLIEST_EXPIRY_FIRST}`, [`%${q}%`, `%${q}%`]);
}

function assertSkuFree(sku, exceptId = null) {
  const dup = exceptId
    ? getOne('SELECT id FROM products WHERE sku = ? AND id != ?', [sku, exceptId])
    : getOne('SELECT id FROM products WHERE sku = ?', [sku]);
  if (dup) throw new HttpError(409, `SKU "${sku}" already exists`);
}

// Validates and normalises the grocery fields of a merged product record.
function checkGroceryFields(p) {
  if (!UNITS.includes(p.unit)) {
    throw new HttpError(400, `Unit must be one of: ${UNITS.join(', ')}`);
  }
  p.storage_type = String(p.storage_type || 'AMBIENT').toUpperCase();
  if (!STORAGE_TYPES.includes(p.storage_type)) {
    throw new HttpError(400, `Storage type must be one of: ${STORAGE_TYPES.join(', ')}`);
  }
  p.expiry_date = p.expiry_date || null;
  if (p.expiry_date && !/^\d{4}-\d{2}-\d{2}$/.test(p.expiry_date)) {
    throw new HttpError(400, 'Expiry date must be in YYYY-MM-DD format');
  }
  p.is_perishable = p.is_perishable ? 1 : 0;
  if (p.is_perishable && !p.expiry_date) {
    throw new HttpError(400, 'Perishable items must have an expiry date');
  }
  p.batch_no = p.batch_no || null;
  return p;
}

function create(body) {
  if (!body.sku || !body.name) throw new HttpError(400, 'SKU and Name are required');
  assertSkuFree(body.sku);

  const p = checkGroceryFields({ unit: 'pcs', ...body });
  try {
    const id = insertAndGetId(
      `INSERT INTO products (sku, name, description, price, quantity, min_stock_level, location, category_id,
                             unit, batch_no, expiry_date, is_perishable, storage_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [p.sku, p.name, p.description || null, p.price || 0, p.quantity || 0, p.min_stock_level || 10,
       p.location || null, p.category_id || null,
       p.unit, p.batch_no, p.expiry_date, p.is_perishable, p.storage_type]
    );
    save();
    return get(id);
  } catch (err) {
    throw new HttpError(400, err.message);
  }
}

function update(id, body) {
  const existing = getOne('SELECT * FROM products WHERE id = ?', [Number(id)]);
  if (!existing) throw new HttpError(404, 'Product not found');
  if (body.sku) assertSkuFree(body.sku, existing.id);

  const merged = { ...existing };
  for (const [k, v] of Object.entries(body)) if (v !== undefined) merged[k] = v;
  merged.sku = body.sku || existing.sku;
  merged.name = body.name || existing.name;
  const p = checkGroceryFields(merged);

  try {
    runQuery(`
      UPDATE products SET
        sku = ?, name = ?, description = ?, price = ?, quantity = ?,
        min_stock_level = ?, location = ?, category_id = ?,
        unit = ?, batch_no = ?, expiry_date = ?, is_perishable = ?, storage_type = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `, [p.sku, p.name, p.description, p.price, p.quantity, p.min_stock_level, p.location, p.category_id,
        p.unit, p.batch_no, p.expiry_date, p.is_perishable, p.storage_type, existing.id]);
    save();
    return get(existing.id);
  } catch (err) {
    throw new HttpError(400, err.message);
  }
}

function remove(id) {
  const existing = getOne('SELECT id FROM products WHERE id = ?', [Number(id)]);
  if (!existing) throw new HttpError(404, 'Product not found');
  runQuery('DELETE FROM products WHERE id = ?', [existing.id]);
  save();
}

// ── Engine-to-engine API ─────────────────────────────────────
// Used by the Catalog engine when a category is deleted.
function unassignCategory(categoryId) {
  runQuery('UPDATE products SET category_id = NULL WHERE category_id = ?', [Number(categoryId)]);
}

// Stock movement primitive (quick +/- in the UI, and the Phase 2 Orders engine).
// delta > 0 = inbound receipt, delta < 0 = outbound dispatch.
// Rejects negative stock and dispatching expired stock. Does not call save();
// the caller commits once, so a multi-item order stays atomic.
function adjustStock(productId, delta) {
  delta = Number(delta);
  if (!Number.isInteger(delta) || delta === 0) throw new HttpError(400, 'delta must be a non-zero integer');

  const product = getOne(`SELECT id, sku, quantity, expiry_date,
      (expiry_date IS NOT NULL AND expiry_date < date('now')) AS is_expired
    FROM products WHERE id = ?`, [Number(productId)]);
  if (!product) throw new HttpError(404, `Product ${productId} not found`);
  if (delta < 0 && product.is_expired) {
    throw new HttpError(400, `Cannot dispatch ${product.sku}: batch expired on ${product.expiry_date}`);
  }
  if (product.quantity + delta < 0) {
    throw new HttpError(400, `Insufficient stock for ${product.sku}: have ${product.quantity}, need ${-delta}`);
  }
  runQuery("UPDATE products SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?", [delta, product.id]);
  return product.quantity + delta;
}

module.exports = {
  UNITS, STORAGE_TYPES, EXPIRY_ALERT_DAYS,
  list, get, stats, fefo, create, update, remove, unassignCategory, adjustStock,
};
