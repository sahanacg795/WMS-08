// E1 - Batches (FR6): batch number, manufacture / expiry dates, put-away bin.
// A batch's quantity is derived from the ledger (v_batch_stock), never stored.
const { getAll, getOne, insertAndGetId } = require('../../db/init');
const { HttpError } = require('../../core/errors');
const { isDate, isPositiveInt } = require('./constants');
const audit = require('../e4-audit/audit.service');

const SELECT = `
  SELECT b.batch_id AS id, b.batch_id, b.product_id, p.sku, p.name AS product_name, p.unit,
         b.batch_number, b.manufacture_date, b.expiry_date, b.bin_id, bn.location_code,
         CAST(COALESCE((SELECT SUM(v.qty) FROM v_batch_stock v WHERE v.batch_id = b.batch_id), 0) AS SIGNED) AS quantity,
         DATEDIFF(b.expiry_date, CURDATE()) AS days_to_expiry,
         (b.expiry_date IS NOT NULL AND b.expiry_date < CURDATE()) AS is_expired
  FROM batches b
  JOIN products p ON p.product_id = b.product_id
  JOIN bins bn ON bn.bin_id = b.bin_id`;

async function list({ product_id, bin_id, include_empty } = {}) {
  let sql = `${SELECT} WHERE 1=1`;
  const params = [];
  if (product_id) { sql += ' AND b.product_id = ?'; params.push(Number(product_id)); }
  if (bin_id) { sql += ' AND b.bin_id = ?'; params.push(Number(bin_id)); }
  sql += ' ORDER BY b.expiry_date IS NULL, b.expiry_date, b.batch_id';
  const rows = await getAll(sql, params);
  return include_empty === 'true' || include_empty === true ? rows : rows.filter((r) => r.quantity > 0);
}

async function get(id, conn) {
  const batch = await getOne(`${SELECT} WHERE b.batch_id = ?`, [Number(id)], conn);
  if (!batch) throw new HttpError(404, 'Batch not found');
  return batch;
}

// `conn` lets FR4 receiving create the batch inside its GRN transaction
async function create(body, conn) {
  if (body.quantity !== undefined) {
    throw new HttpError(400, 'A batch is created empty; receive its stock with POST /api/transactions (STOCK_IN)');
  }
  if (!isPositiveInt(body.product_id)) throw new HttpError(400, 'product_id is required');
  if (!isPositiveInt(body.bin_id)) throw new HttpError(400, 'bin_id is required');
  const number = String(body.batch_number || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9\-_/]{0,49}$/.test(number)) {
    throw new HttpError(400, 'batch_number must be 1-50 characters: letters, digits, - _ /');
  }
  const mfg = body.manufacture_date || null;
  const exp = body.expiry_date || null;
  if (mfg && !isDate(mfg)) throw new HttpError(400, 'manufacture_date must be YYYY-MM-DD');
  if (exp && !isDate(exp)) throw new HttpError(400, 'expiry_date must be YYYY-MM-DD');
  if (mfg && exp && exp < mfg) throw new HttpError(400, 'expiry_date cannot be before manufacture_date');

  const product = await getOne('SELECT product_id, sku, storage_type, is_perishable FROM products WHERE product_id = ?', [Number(body.product_id)], conn);
  if (!product) throw new HttpError(400, `Unknown product ${body.product_id}`);
  if (product.is_perishable && !exp) throw new HttpError(400, `${product.sku} is perishable: expiry_date is required`);
  const bin = await getOne('SELECT bin_id, location_code, storage_type FROM bins WHERE bin_id = ?', [Number(body.bin_id)], conn);
  if (!bin) throw new HttpError(400, `Unknown bin ${body.bin_id}`);
  if (bin.storage_type !== product.storage_type) {
    throw new HttpError(422, `${product.sku} needs ${product.storage_type} storage; bin ${bin.location_code} is ${bin.storage_type}`);
  }
  try {
    const id = await insertAndGetId(
      'INSERT INTO batches (product_id, batch_number, manufacture_date, expiry_date, bin_id) VALUES (?, ?, ?, ?, ?)',
      [product.product_id, number, mfg, exp, bin.bin_id],
      conn
    );
    const batch = await get(id, conn);
    await audit.record({ engine: 'E1', entityType: 'BATCH', entityId: id, action: 'CREATED',
      newValue: { sku: product.sku, batch_number: number, expiry_date: exp, bin: bin.location_code } }, conn);
    return batch;
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, `Batch ${number} already exists for ${product.sku}`);
    throw err;
  }
}

module.exports = { list, get, create };
