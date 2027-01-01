// ====================================================================
// E1 - Products (FR1, FR5): master data only. Stock quantities shown here
// are READ from stock_balance / the ledger; they cannot be written here.
// ====================================================================
const { getAll, getOne, insertAndGetId, runQuery } = require('../../db/init');
const { HttpError } = require('../../core/errors');
const { parsePage } = require('../../core/pagination');
const audit = require('../e4-audit/audit.service');
const { skuIndex, normalise } = require('./sku-index');
const { UNITS, STORAGE_TYPES, EXPIRY_ALERT_DAYS, isPositiveInt } = require('./constants');

// `quantity`, `location`, `expiry_date`, `batch_no` are derived (read-only):
//   quantity    = SUM(stock_balance.available_qty) over all bins
//   location    = bins currently holding stock
//   expiry_date = earliest expiry among batches that still have stock
const PRODUCT_SELECT = `
  SELECT p.product_id AS id, p.product_id, p.sku, p.name, p.description,
         p.category_id, c.name AS category_name, p.unit, p.price,
         p.reorder_level, p.reorder_level AS min_stock_level,
         p.is_perishable, p.storage_type, p.created_at, p.updated_at,
         CAST(COALESCE(sb.available_qty, 0) AS SIGNED) AS quantity,
         CAST(COALESCE(sb.reserved_qty, 0) AS SIGNED) AS reserved_qty,
         sb.locations AS location,
         bs.next_expiry AS expiry_date,
         DATEDIFF(bs.next_expiry, CURDATE()) AS days_to_expiry,
         bs.next_batch AS batch_no,
         COALESCE(bs.batch_count, 0) AS batch_count,
         (SELECT MAX(l.created_at) FROM stock_ledger l WHERE l.product_id = p.product_id) AS last_movement_at
  FROM products p
  LEFT JOIN categories c ON c.category_id = p.category_id
  LEFT JOIN (
    SELECT s.product_id, SUM(s.available_qty) AS available_qty, SUM(s.reserved_qty) AS reserved_qty,
           GROUP_CONCAT(CASE WHEN s.available_qty > 0 THEN bn.location_code END
                        ORDER BY bn.location_code SEPARATOR ', ') AS locations
    FROM stock_balance s JOIN bins bn ON bn.bin_id = s.bin_id
    GROUP BY s.product_id
  ) sb ON sb.product_id = p.product_id
  LEFT JOIN (
    SELECT v.product_id, MIN(v.expiry_date) AS next_expiry, COUNT(DISTINCT v.batch_id) AS batch_count,
           SUBSTRING_INDEX(GROUP_CONCAT(v.batch_number ORDER BY v.expiry_date IS NULL, v.expiry_date SEPARATOR ','), ',', 1) AS next_batch
    FROM v_batch_stock v
    WHERE v.qty > 0
    GROUP BY v.product_id
  ) bs ON bs.product_id = p.product_id`;

const STOCK_FIELDS = ['quantity', 'available_qty', 'reserved_qty'];
const SKU_RE = /^[A-Z0-9][A-Z0-9-]{2,49}$/;

function buildFilter({ search, category_id, storage_type, expiry }) {
  let sql = ' WHERE 1=1';
  const params = [];
  if (search) {
    sql += ' AND (p.name LIKE ? OR p.sku LIKE ?)';
    params.push(`%${search}%`, `%${search}%`);
  }
  if (category_id) { sql += ' AND p.category_id = ?'; params.push(Number(category_id)); }
  if (storage_type) { sql += ' AND p.storage_type = ?'; params.push(String(storage_type).toUpperCase()); }
  if (expiry === 'EXPIRED') sql += ' AND bs.next_expiry < CURDATE()';
  if (expiry === 'SOON') sql += ` AND bs.next_expiry BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL ${EXPIRY_ALERT_DAYS} DAY)`;
  return { sql, params };
}

// product_id breaks ties, so a row cannot move between two pages
const orderBy = (expiry) => (expiry ? ' ORDER BY bs.next_expiry ASC, p.product_id' : ' ORDER BY p.name ASC, p.product_id');

async function list(query = {}) {
  const { sql, params } = buildFilter(query);
  return getAll(`${PRODUCT_SELECT}${sql}${orderBy(query.expiry)}`, params);
}

// GET /api/products: everything, or one page with ?limit=&offset=
async function listPage(query = {}) {
  const page = parsePage(query);
  if (!page) {
    const rows = await list(query);
    return { rows, total: rows.length };
  }
  const { sql, params } = buildFilter(query);
  // Only the expiry filter needs the derived stock columns to count rows
  const countSql = query.expiry
    ? `SELECT COUNT(*) AS n FROM (${PRODUCT_SELECT}${sql}) AS matching`
    : `SELECT COUNT(*) AS n FROM products p${sql}`;
  const [rows, count] = await Promise.all([
    getAll(`${PRODUCT_SELECT}${sql}${orderBy(query.expiry)} LIMIT ? OFFSET ?`, [...params, page.limit, page.offset]),
    getOne(countSql, params),
  ]);
  return { rows, total: count.n };
}

async function get(id) {
  const product = await getOne(`${PRODUCT_SELECT} WHERE p.product_id = ?`, [Number(id)]);
  if (!product) throw new HttpError(404, 'Product not found');
  return product;
}

// O(1) hash-map lookup, then fetch the row by primary key
async function getBySku(sku) {
  const id = skuIndex.get(sku);
  if (!id) throw new HttpError(404, `SKU ${normalise(sku)} not found`);
  return get(id);
}

function rejectStockFields(body) {
  const hit = STOCK_FIELDS.find((f) => body[f] !== undefined && body[f] !== null && body[f] !== '');
  if (hit) {
    throw new HttpError(400, `"${hit}" cannot be set on a product. Stock changes only through E2: POST /api/transactions`);
  }
}

function validate(p) {
  p.sku = normalise(p.sku);
  if (!SKU_RE.test(p.sku)) throw new HttpError(400, 'SKU must be 3-50 characters: letters, digits and hyphens (e.g. GRO-DAI-006)');
  p.name = String(p.name || '').trim();
  if (!p.name || p.name.length > 200) throw new HttpError(400, 'Name is required (max 200 characters)');
  if (!UNITS.includes(p.unit)) throw new HttpError(400, `Unit must be one of: ${UNITS.join(', ')}`);
  p.price = p.price === undefined || p.price === null || p.price === '' ? 0 : Number(p.price);
  if (!Number.isFinite(p.price) || p.price < 0) throw new HttpError(400, 'Price must be a non-negative number');
  if (!isPositiveInt(p.reorder_level)) throw new HttpError(400, 'Reorder level must be a positive whole number');
  p.reorder_level = Number(p.reorder_level);
  p.storage_type = String(p.storage_type || 'AMBIENT').toUpperCase();
  if (!STORAGE_TYPES.includes(p.storage_type)) throw new HttpError(400, `Storage type must be one of: ${STORAGE_TYPES.join(', ')}`);
  p.is_perishable = p.is_perishable ? 1 : 0;
  p.category_id = p.category_id ? Number(p.category_id) : null;
  p.description = p.description ? String(p.description) : null;
  return p;
}

function dbError(err) {
  if (err instanceof HttpError) return err;
  if (err.code === 'ER_DUP_ENTRY') return new HttpError(409, 'SKU already exists');
  if (err.code === 'ER_NO_REFERENCED_ROW_2') return new HttpError(400, 'Category does not exist');
  return err;
}

// Accept the old field name from earlier clients
const withReorder = (body) => ({ ...body, reorder_level: body.reorder_level ?? body.min_stock_level });

async function create(body) {
  rejectStockFields(body);
  const p = validate({ unit: 'pcs', reorder_level: 10, ...withReorder(body) });
  if (skuIndex.get(p.sku)) throw new HttpError(409, `SKU "${p.sku}" already exists`);
  try {
    const id = await insertAndGetId(
      `INSERT INTO products (sku, name, description, category_id, unit, price, reorder_level, is_perishable, storage_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [p.sku, p.name, p.description, p.category_id, p.unit, p.price, p.reorder_level, p.is_perishable, p.storage_type]
    );
    skuIndex.set(p.sku, id);
    const created = await get(id);
    await audit.record({ engine: 'E1', entityType: 'PRODUCT', entityId: id, action: 'CREATED',
      newValue: { sku: p.sku, name: p.name, unit: p.unit, price: p.price, reorder_level: p.reorder_level, storage_type: p.storage_type } });
    return created;
  } catch (err) {
    throw dbError(err);
  }
}

async function update(id, body) {
  rejectStockFields(body);
  const existing = await get(id);
  const merged = { ...existing };
  for (const [k, v] of Object.entries(withReorder(body))) if (v !== undefined) merged[k] = v;
  const p = validate(merged);
  if (p.storage_type !== existing.storage_type && existing.quantity > 0) {
    throw new HttpError(422, `Cannot change storage type of ${existing.sku} while ${existing.quantity} ${existing.unit} are in stock`);
  }
  const other = skuIndex.get(p.sku);
  if (other && other !== existing.product_id) throw new HttpError(409, `SKU "${p.sku}" already exists`);
  try {
    await runQuery(
      `UPDATE products SET sku = ?, name = ?, description = ?, category_id = ?, unit = ?, price = ?,
              reorder_level = ?, is_perishable = ?, storage_type = ?
       WHERE product_id = ?`,
      [p.sku, p.name, p.description, p.category_id, p.unit, p.price, p.reorder_level, p.is_perishable, p.storage_type, existing.product_id]
    );
    if (p.sku !== existing.sku) skuIndex.delete(existing.sku);
    skuIndex.set(p.sku, existing.product_id);
    const fields = ['sku', 'name', 'description', 'category_id', 'unit', 'price', 'reorder_level', 'is_perishable', 'storage_type'];
    const changed = fields.filter((f) => String(existing[f]) !== String(p[f]));
    if (changed.length) {
      await audit.record({ engine: 'E1', entityType: 'PRODUCT', entityId: existing.product_id, action: 'UPDATED',
        oldValue: Object.fromEntries(changed.map((f) => [f, existing[f]])), newValue: Object.fromEntries(changed.map((f) => [f, p[f]])) });
    }
    return get(existing.product_id);
  } catch (err) {
    throw dbError(err);
  }
}

// The ledger is immutable, so a product with any stock history is kept.
async function remove(id) {
  const existing = await get(id);
  const used = await getOne('SELECT COUNT(*) AS n FROM stock_ledger WHERE product_id = ?', [existing.product_id]);
  if (used.n > 0) {
    throw new HttpError(409, `${existing.sku} has ${used.n} ledger entries and cannot be deleted (the stock history is kept)`);
  }
  await runQuery('DELETE FROM stock_balance WHERE product_id = ?', [existing.product_id]);
  await runQuery('DELETE FROM batches WHERE product_id = ?', [existing.product_id]);
  await runQuery('DELETE FROM products WHERE product_id = ?', [existing.product_id]);
  skuIndex.delete(existing.sku);
  await audit.record({ engine: 'E1', entityType: 'PRODUCT', entityId: existing.product_id, action: 'DELETED', oldValue: { sku: existing.sku, name: existing.name } });
}

async function stats() {
  const products = await list();
  const horizon = `DATE_ADD(CURDATE(), INTERVAL ${EXPIRY_ALERT_DAYS} DAY)`;
  const [categories, expiringList, expiredAgg, soonAgg, bins] = await Promise.all([
    getAll('SELECT category_id AS id, name FROM categories'),
    getAll(`
      SELECT v.batch_id, p.product_id AS id, p.sku, p.name, p.unit, v.batch_number AS batch_no,
             bn.location_code, CAST(v.qty AS SIGNED) AS quantity, v.expiry_date,
             DATEDIFF(v.expiry_date, CURDATE()) AS days_to_expiry
      FROM v_batch_stock v
      JOIN products p ON p.product_id = v.product_id
      JOIN bins bn ON bn.bin_id = v.bin_id
      WHERE v.qty > 0 AND v.expiry_date IS NOT NULL AND v.expiry_date <= ${horizon}
      ORDER BY v.expiry_date ASC LIMIT 8`),
    getOne(`SELECT COUNT(*) AS n, COALESCE(SUM(v.qty * p.price), 0) AS value
            FROM v_batch_stock v JOIN products p ON p.product_id = v.product_id
            WHERE v.qty > 0 AND v.expiry_date < CURDATE()`),
    getOne(`SELECT COUNT(*) AS n FROM v_batch_stock v
            WHERE v.qty > 0 AND v.expiry_date BETWEEN CURDATE() AND ${horizon}`),
    getAll('SELECT bin_id, location_code, storage_type, capacity, current_fill FROM bins ORDER BY location_code'),
  ]);

  const value = (p) => Number(p.price) * Number(p.quantity);
  const byStorage = {};
  for (const p of products) {
    const s = (byStorage[p.storage_type] ||= { storage_type: p.storage_type, count: 0, valuation: 0 });
    s.count += 1;
    s.valuation += value(p);
  }
  const lowOrOut = products.filter((p) => p.quantity <= p.reorder_level).sort((a, b) => a.quantity - b.quantity);

  return {
    totalProducts: products.length,
    inStock: products.filter((p) => p.quantity > p.reorder_level).length,
    lowStock: products.filter((p) => p.quantity > 0 && p.quantity <= p.reorder_level).length,
    outOfStock: products.filter((p) => p.quantity === 0).length,
    totalInventoryValue: products.reduce((s, p) => s + value(p), 0),
    perishable: products.filter((p) => p.is_perishable).length,
    expiryAlertDays: EXPIRY_ALERT_DAYS,
    expired: Number(expiredAgg.n),          // batches with stock past expiry
    expiringSoon: Number(soonAgg.n),        // batches expiring within the alert window
    expiredValue: Number(expiredAgg.value),
    expiringList,
    storageBreakdown: Object.values(byStorage).sort((a, b) => a.storage_type.localeCompare(b.storage_type)),
    categoryBreakdown: categories.map((c) => {
      const ps = products.filter((p) => p.category_id === c.id);
      return { id: c.id, name: c.name, count: ps.length, valuation: ps.reduce((s, p) => s + value(p), 0) };
    }).sort((a, b) => b.valuation - a.valuation),
    lowStockList: lowOrOut.slice(0, 6),
    recentItems: [...products].sort((a, b) => String(b.last_movement_at || '').localeCompare(String(a.last_movement_at || ''))).slice(0, 6),
    binUtilisation: bins.map((b) => ({ ...b, utilisation_pct: Math.round((b.current_fill / b.capacity) * 1000) / 10 })),
  };
}

module.exports = { list, listPage, get, getBySku, create, update, remove, stats };
