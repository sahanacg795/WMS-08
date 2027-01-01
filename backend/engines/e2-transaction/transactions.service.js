// ====================================================================
// E2 - Transaction & Concurrency Management Engine (FR2, FR8, NFR2)
// The ONLY code path that changes stock. Every request:
//   1. is shape-validated and permission-checked (RBAC per transaction type)
//   2. runs in one MySQL transaction:
//        lock stock_balance row(s) + bin row(s) with SELECT ... FOR UPDATE
//        -> idempotency check -> business validation
//        -> INSERT stock_ledger row(s) -> UPDATE stock_balance + bins.current_fill
//   3. commits, or rolls back with nothing stored
//        -> E4 audit row per ledger row + E1 stock-alert check
//   3. commits, or rolls back with nothing stored (ledger, balance, audit, alerts)
// Deadlocks / lock timeouts are retried up to 3 times (db/init.js withTransaction).
// E3 (dispatch, returns) and E1 receiving (GRN stock-in) call
// applyTransaction() inside their own transaction, so their order/GRN
// update and the ledger entry commit together.
// ====================================================================
const { getAll, getOne, withTransaction } = require('../../db/init');
const { HttpError } = require('../../core/errors');
const { parsePage } = require('../../core/pagination');
const { can } = require('./roles');
const e1 = require('../e1-inventory/interface'); // E1 <-> E2 contract
const e1Alerts = require('../e1-inventory/alerts'); // E1 -> E4 alert events
const audit = require('../e4-audit/audit.service'); // E2 -> E4 ledger events

const TYPES = ['STOCK_IN', 'STOCK_OUT', 'ADJUSTMENT', 'TRANSFER', 'RETURN'];
const MAX_QTY = 1000000;

const isPositiveInt = (v) => Number.isInteger(Number(v)) && Number(v) > 0;

// 1. Shape validation (400)
function normalize(input = {}) {
  const type = String(input.type || '').trim().toUpperCase().replace(/-/g, '_');
  if (!TYPES.includes(type)) throw new HttpError(400, `type must be one of: ${TYPES.join(', ')}`);

  const key = typeof input.idempotency_key === 'string' ? input.idempotency_key.trim() : '';
  if (!key || key.length > 100) throw new HttpError(400, 'idempotency_key is required (1-100 characters)');

  for (const f of ['product_id', 'bin_id', 'batch_id']) {
    if (!isPositiveInt(input[f])) throw new HttpError(400, `${f} must be a positive integer`);
  }
  const quantity = Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity === 0 || Math.abs(quantity) > MAX_QTY) {
    throw new HttpError(400, `quantity must be a non-zero integer up to ${MAX_QTY}`);
  }
  if (type !== 'ADJUSTMENT' && quantity < 0) {
    throw new HttpError(400, `quantity must be positive for ${type} (direction comes from the type)`);
  }
  const reason = input.reason ? String(input.reason).trim().slice(0, 255) : null;
  if (type === 'ADJUSTMENT' && (!reason || reason.length < 3)) {
    throw new HttpError(400, 'reason is required for ADJUSTMENT (e.g. damage, loss, count correction)');
  }

  let toBin = null;
  if (type === 'TRANSFER') {
    if (!isPositiveInt(input.to_bin_id)) throw new HttpError(400, 'to_bin_id must be a positive integer for TRANSFER');
    toBin = Number(input.to_bin_id);
    if (toBin === Number(input.bin_id)) throw new HttpError(400, 'to_bin_id must differ from bin_id');
  }

  return {
    type,
    key,
    productId: Number(input.product_id),
    binId: Number(input.bin_id),
    batchId: Number(input.batch_id),
    toBinId: toBin,
    quantity,
    reason,
    referenceType: input.reference_type ? String(input.reference_type).trim().toUpperCase().slice(0, 30) : 'MANUAL',
    referenceId: input.reference_id !== undefined && input.reference_id !== null ? String(input.reference_id).slice(0, 50) : null,
  };
}

// Result shape (same for a fresh commit and a 409 replay)
function formatResult(rows) {
  const out = rows.find((r) => r.transaction_type === 'TRANSFER_OUT');
  const inn = rows.find((r) => r.transaction_type === 'TRANSFER_IN');
  if (out && inn) {
    return {
      type: 'TRANSFER',
      ledger_ids: [out.ledger_id, inn.ledger_id],
      product_id: out.product_id,
      batch_id: out.batch_id,
      quantity: inn.quantity,
      from: { bin_id: out.bin_id, new_balance: out.balance_after },
      to: { bin_id: inn.bin_id, new_balance: inn.balance_after },
      idempotency_key: out.idempotency_key,
      committed_at: out.created_at,
    };
  }
  const r = rows[0];
  return {
    ledger_id: r.ledger_id,
    type: r.transaction_type,
    product_id: r.product_id,
    bin_id: r.bin_id,
    batch_id: r.batch_id,
    quantity: r.quantity,
    new_balance: r.balance_after,
    idempotency_key: r.idempotency_key,
    committed_at: r.created_at,
  };
}

async function findByKey(key, conn) {
  return getAll('SELECT * FROM stock_ledger WHERE idempotency_key IN (?, ?) ORDER BY ledger_id', [key, `${key}:in`], conn);
}

// 2. The transaction itself
async function execute(conn, r, user, opts = {}) {
  const product = await e1.getProductRef(conn, r.productId);
  if (!product) throw new HttpError(400, `Unknown product ${r.productId}`);
  const batch = await e1.getBatchRef(conn, r.batchId);
  if (!batch || batch.product_id !== product.product_id) {
    throw new HttpError(400, `Batch ${r.batchId} does not belong to product ${product.sku}`);
  }

  // Lock every (product, bin) balance row and bin row we touch, in ascending
  // bin order, so two transfers between the same bins cannot deadlock.
  const binIds = [r.binId, r.toBinId].filter(Boolean).sort((a, b) => a - b);
  const bins = {};
  const balances = {};
  for (const id of binIds) {
    bins[id] = await e1.getBinForUpdate(conn, id);
    if (!bins[id]) throw new HttpError(400, `Unknown bin ${id}`);
    balances[id] = await e1.lockBalance(conn, product.product_id, id);
  }

  // Idempotency check AFTER the locks: a concurrent request with the same key
  // waits on the lock above, then sees the committed row here.
  const existing = await findByKey(r.key, conn);
  if (existing.length) {
    throw new HttpError(409, 'Duplicate idempotency_key: this request was already processed', { original: formatResult(existing) });
  }

  // Movement legs: [binId, signed delta, ledger type]
  const legs = {
    STOCK_IN: [[r.binId, r.quantity, 'STOCK_IN']],
    RETURN: [[r.binId, r.quantity, 'RETURN']],
    STOCK_OUT: [[r.binId, -r.quantity, 'STOCK_OUT']],
    ADJUSTMENT: [[r.binId, r.quantity, 'ADJUSTMENT']],
    TRANSFER: [[r.binId, -r.quantity, 'TRANSFER_OUT'], [r.toBinId, r.quantity, 'TRANSFER_IN']],
  }[r.type];

  // Business validation (422 = understood but not allowed by stock rules)
  if ((r.type === 'STOCK_IN' || r.type === 'RETURN') && batch.bin_id !== r.binId) {
    throw new HttpError(400, `Batch ${batch.batch_number} is put away in bin ${batch.bin_id}; ${r.type} must go to that bin`);
  }
  for (const [binId, delta] of legs) {
    const bin = bins[binId];
    if (delta > 0) {
      if (bin.storage_type !== product.storage_type) {
        throw new HttpError(422, `${product.sku} needs ${product.storage_type} storage; bin ${bin.location_code} is ${bin.storage_type}`);
      }
      if (bin.current_fill + delta > bin.capacity) {
        throw new HttpError(422, `Bin ${bin.location_code} capacity exceeded: ${bin.current_fill}/${bin.capacity} used, ${delta} more requested`);
      }
    } else {
      const want = -delta;
      const batchQty = await e1.getBatchStockInBin(conn, batch.batch_id, binId);
      const available = balances[binId].available_qty;
      if (batchQty < want || available < want) {
        throw new HttpError(422, `Insufficient stock: batch ${batch.batch_number} in bin ${bin.location_code} has ${batchQty}, requested ${want}`);
      }
      // Stock reserved for orders (E3 pick lists) can only leave through that
      // order's dispatch, which passes opts.consumeReservation.
      const batchReserved = await e1.getBatchReserved(conn, batch.batch_id, binId);
      if (opts.consumeReservation) {
        if (batchReserved < want) throw new Error(`Reservation mismatch on batch ${batch.batch_number}: ${batchReserved} reserved, ${want} dispatched`);
      } else if (batchQty - batchReserved < want) {
        throw new HttpError(422, `Insufficient free stock: batch ${batch.batch_number} in bin ${bin.location_code} has ${batchQty}, of which ${batchReserved} reserved for orders; requested ${want}`);
      }
      if (r.type === 'STOCK_OUT' && batch.is_expired) {
        throw new HttpError(422, `Cannot dispatch batch ${batch.batch_number}: expired on ${batch.expiry_date}`);
      }
    }
  }

  // Write: ledger row + balance + bin fill, per leg, in this one transaction
  const ids = [];
  for (const [binId, delta, ledgerType] of legs) {
    // Release the reservation first: CHECK (reserved_qty <= available_qty) is
    // tested per statement, so lowering available_qty first could break it.
    if (opts.consumeReservation && delta < 0) await e1.changeReservation(conn, product.product_id, batch.batch_id, binId, delta);
    const newBalance = await e1.applyBalanceChange(conn, product.product_id, binId, delta);
    await e1.adjustBinFill(conn, binId, delta);
    const [res] = await conn.query(
      `INSERT INTO stock_ledger (product_id, bin_id, batch_id, transaction_type, quantity, balance_after,
                                 reference_type, reference_id, reason, idempotency_key, user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [product.product_id, binId, batch.batch_id, ledgerType, delta, newBalance, r.referenceType, r.referenceId,
        r.reason, ledgerType === 'TRANSFER_IN' ? `${r.key}:in` : r.key, user.user_id]
    );
    ids.push(res.insertId);
  }
  const rows = await getAll(`SELECT * FROM stock_ledger WHERE ledger_id IN (${ids.map(() => '?').join(',')}) ORDER BY ledger_id`, ids, conn);

  // Committed ledger entry -> E4 audit trail (same transaction: Committed -> Logged)
  for (const row of rows) {
    await audit.record({ engine: 'E2', entityType: 'STOCK_LEDGER', entityId: row.ledger_id, action: row.transaction_type,
      newValue: { sku: product.sku, bin_id: row.bin_id, batch_id: row.batch_id, quantity: row.quantity, balance_after: row.balance_after,
        reference_type: row.reference_type, reference_id: row.reference_id, reason: row.reason, idempotency_key: row.idempotency_key },
      userId: user.user_id }, conn);
  }
  // Balance changed -> E1 re-checks low / out-of-stock alerts (E1 -> E4)
  await e1Alerts.evaluateStock(conn, product.product_id);
  return formatResult(rows);
}

// Public API
// For other engines: validate + RBAC + execute on the caller's transaction.
//   opts.consumeReservation - E3 dispatch only: the stock-out takes stock
//   that E3 reserved for this order (and releases the reservation).
async function applyTransaction(conn, input, user, opts = {}) {
  const r = normalize(input);
  if (!can(user.role, `txn.${r.type}`)) {
    throw new HttpError(403, `Role ${user.role} is not allowed to perform ${r.type}`);
  }
  return execute(conn, r, user, opts);
}

// POST /api/transactions: one stock change in its own transaction
async function createTransaction(input, user) {
  const r = normalize(input);
  if (!can(user.role, `txn.${r.type}`)) {
    throw new HttpError(403, `Role ${user.role} is not allowed to perform ${r.type}`);
  }
  try {
    return await withTransaction((conn) => execute(conn, r, user));
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY' && /idempotency/.test(err.sqlMessage || '')) {
      const original = await findByKey(r.key);
      throw new HttpError(409, 'Duplicate idempotency_key: this request was already processed', { original: formatResult(original) });
    }
    throw err;
  }
}

async function listLedger({ product_id, bin_id, batch_id, type, limit, offset } = {}) {
  const page = parsePage({ limit, offset }, { max: 500, always: true });
  const select = `
    SELECT l.ledger_id, l.transaction_type, l.quantity, l.balance_after, l.reference_type, l.reference_id,
           l.reason, l.idempotency_key, l.created_at,
           l.product_id, p.sku, p.name AS product_name, p.unit,
           l.bin_id, bn.location_code,
           l.batch_id, b.batch_number,
           l.user_id, u.username`;
  const from = `
    FROM stock_ledger l
    JOIN products p ON p.product_id = l.product_id
    JOIN bins bn ON bn.bin_id = l.bin_id
    LEFT JOIN batches b ON b.batch_id = l.batch_id
    JOIN users u ON u.user_id = l.user_id`;
  let where = ' WHERE 1=1';
  const params = [];
  if (product_id) { where += ' AND l.product_id = ?'; params.push(Number(product_id)); }
  if (bin_id) { where += ' AND l.bin_id = ?'; params.push(Number(bin_id)); }
  if (batch_id) { where += ' AND l.batch_id = ?'; params.push(Number(batch_id)); }
  if (type) { where += ' AND l.transaction_type = ?'; params.push(String(type).toUpperCase()); }
  const total = (await getOne(`SELECT COUNT(*) AS n FROM stock_ledger l${where}`, params)).n;
  const rows = await getAll(`${select}${from}${where} ORDER BY l.ledger_id DESC LIMIT ? OFFSET ?`, [...params, page.limit, page.offset]);
  return { rows, total };
}

async function getLedgerEntry(id) {
  const row = await getOne('SELECT * FROM stock_ledger WHERE ledger_id = ?', [Number(id)]);
  if (!row) throw new HttpError(404, 'Ledger entry not found');
  return row;
}

module.exports = { TYPES, createTransaction, applyTransaction, listLedger, getLedgerEntry, normalize, findByKey, formatResult };
