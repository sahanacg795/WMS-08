// E1 - Warehouse bins (FR5): location, storage zone, capacity.
// current_fill is maintained by E2 together with the ledger; read-only here.
const { getAll, getOne, insertAndGetId, runQuery } = require('../../db/init');
const { HttpError } = require('../../core/errors');
const audit = require('../e4-audit/audit.service');
const { STORAGE_TYPES, isPositiveInt } = require('./constants');

const SELECT = `
  SELECT b.bin_id AS id, b.bin_id, b.location_code, b.zone_name, b.storage_type, b.capacity, b.current_fill,
         ROUND(b.current_fill * 100 / b.capacity, 1) AS utilisation_pct,
         (SELECT COUNT(*) FROM stock_balance s WHERE s.bin_id = b.bin_id AND s.available_qty > 0) AS product_count
  FROM bins b`;
const CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;

function list({ storage_type } = {}) {
  if (storage_type) return getAll(`${SELECT} WHERE b.storage_type = ? ORDER BY b.location_code`, [String(storage_type).toUpperCase()]);
  return getAll(`${SELECT} ORDER BY b.location_code`);
}

async function get(id) {
  const bin = await getOne(`${SELECT} WHERE b.bin_id = ?`, [Number(id)]);
  if (!bin) throw new HttpError(404, 'Bin not found');
  return bin;
}

function validate(b) {
  b.location_code = String(b.location_code || '').trim().toUpperCase();
  if (!CODE_RE.test(b.location_code)) throw new HttpError(400, 'location_code must be 2-30 characters: letters, digits, hyphens (e.g. COLD-R9)');
  b.zone_name = String(b.zone_name || '').trim();
  if (!b.zone_name) throw new HttpError(400, 'zone_name is required');
  b.storage_type = String(b.storage_type || 'AMBIENT').toUpperCase();
  if (!STORAGE_TYPES.includes(b.storage_type)) throw new HttpError(400, `storage_type must be one of: ${STORAGE_TYPES.join(', ')}`);
  if (!isPositiveInt(b.capacity) || Number(b.capacity) > 1000000) throw new HttpError(400, 'capacity must be a positive whole number');
  b.capacity = Number(b.capacity);
  return b;
}

const dup = (err) => (err.code === 'ER_DUP_ENTRY' ? new HttpError(409, 'A bin with this location_code already exists') : err);

async function create(body) {
  if (body.current_fill !== undefined) throw new HttpError(400, 'current_fill is maintained by E2 transactions and cannot be set');
  const b = validate({ ...body });
  try {
    const id = await insertAndGetId('INSERT INTO bins (location_code, zone_name, storage_type, capacity) VALUES (?, ?, ?, ?)',
      [b.location_code, b.zone_name, b.storage_type, b.capacity]);
    await audit.record({ engine: 'E1', entityType: 'BIN', entityId: id, action: 'CREATED',
      newValue: { location_code: b.location_code, storage_type: b.storage_type, capacity: b.capacity } });
    return get(id);
  } catch (err) {
    throw dup(err);
  }
}

async function update(id, body) {
  if (body.current_fill !== undefined) throw new HttpError(400, 'current_fill is maintained by E2 transactions and cannot be set');
  const existing = await get(id);
  const b = validate({ ...existing, ...body });
  if (b.capacity < existing.current_fill) {
    throw new HttpError(422, `Capacity ${b.capacity} is below the current fill of ${existing.current_fill}`);
  }
  if (b.storage_type !== existing.storage_type && existing.current_fill > 0) {
    throw new HttpError(422, 'Storage type can only change while the bin is empty');
  }
  try {
    await runQuery('UPDATE bins SET location_code = ?, zone_name = ?, storage_type = ?, capacity = ? WHERE bin_id = ?',
      [b.location_code, b.zone_name, b.storage_type, b.capacity, existing.bin_id]);
    await audit.record({ engine: 'E1', entityType: 'BIN', entityId: existing.bin_id, action: 'UPDATED',
      oldValue: { location_code: existing.location_code, capacity: existing.capacity }, newValue: { location_code: b.location_code, capacity: b.capacity } });
    return get(existing.bin_id);
  } catch (err) {
    throw dup(err);
  }
}

async function remove(id) {
  const existing = await get(id);
  const used = await getOne(
    `SELECT (SELECT COUNT(*) FROM stock_ledger WHERE bin_id = ?) + (SELECT COUNT(*) FROM batches WHERE bin_id = ?) AS n`,
    [existing.bin_id, existing.bin_id]
  );
  if (used.n > 0) throw new HttpError(409, `Bin ${existing.location_code} has stock history or batches and cannot be deleted`);
  await runQuery('DELETE FROM stock_balance WHERE bin_id = ?', [existing.bin_id]);
  await runQuery('DELETE FROM bins WHERE bin_id = ?', [existing.bin_id]);
}

module.exports = { list, get, create, update, remove };
