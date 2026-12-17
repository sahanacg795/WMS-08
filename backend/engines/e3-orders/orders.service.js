// ====================================================================
// E3 - Order & Dispatch Management Engine (UC07-UC10, FR6)
// Customer order lifecycle (Sprint 1 4.16):
//   CREATED --allocate--> PICKING | PARTIALLY_FULFILLED | BACKORDERED
//   --pick--> (all picks confirmed) --pack--> PACKED --dispatch--> DISPATCHED
//   (or BACKORDERED while backordered units remain) --return--> RETURNED
//   CANCELLED (documented addition: releases reserved stock)
// Integration contracts:
//   E3 -> E1  lockFreeBatchesFEFO / changeReservation  (availability, FEFO, reserve)
//   E3 -> E2  applyTransaction STOCK_OUT (dispatch) / RETURN (restock), inside the
//             order's own transaction, so order state and ledger commit together
//   E3 -> E4  audit rows for every order status change
// Priority queue: next order = priority DESC, created_at ASC, order_id ASC.
// ====================================================================
const { getAll, getOne, insertAndGetId, runQuery, withTransaction } = require('../../db/init');
const { HttpError } = require('../../core/errors');
const e1 = require('../e1-inventory/interface');
const e2 = require('../e2-transaction/transactions.service');
const audit = require('../e4-audit/audit.service');

const isPositiveInt = (v) => Number.isInteger(Number(v)) && Number(v) > 0 && v !== '' && v !== null;
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const QUEUE_ORDER = 'o.priority DESC, o.created_at ASC, o.order_id ASC';
const DISPOSITIONS = ['RESTOCK', 'SCRAP', 'HOLD'];

// Read
async function getOrder(id, conn) {
  const order = await getOne(
    `SELECT o.*, u.username AS created_by_name FROM customer_orders o JOIN users u ON u.user_id = o.created_by WHERE o.order_id = ?`,
    [Number(id)], conn);
  if (!order) throw new HttpError(404, 'Order not found');
  order.lines = await getAll(
    `SELECT l.*, p.sku, p.name AS product_name, p.unit FROM order_lines l JOIN products p ON p.product_id = l.product_id
     WHERE l.order_id = ? ORDER BY l.line_id`, [order.order_id], conn);
  order.picks = await getAll(
    `SELECT pk.*, p.sku, b.batch_number, b.expiry_date, bn.location_code, u.username AS picked_by_name
     FROM pick_lists pk JOIN products p ON p.product_id = pk.product_id JOIN batches b ON b.batch_id = pk.batch_id
     JOIN bins bn ON bn.bin_id = pk.bin_id LEFT JOIN users u ON u.user_id = pk.picked_by
     WHERE pk.order_id = ? ORDER BY pk.pick_id`, [order.order_id], conn);
  order.dispatch_notes = await getAll('SELECT * FROM dispatch_notes WHERE order_id = ? ORDER BY dispatch_id', [order.order_id], conn);
  order.returns = await getAll(
    `SELECT r.*, p.sku, b.batch_number FROM order_returns r JOIN products p ON p.product_id = r.product_id
     JOIN batches b ON b.batch_id = r.batch_id WHERE r.order_id = ? ORDER BY r.return_id`, [order.order_id], conn);
  return order;
}

function listOrders({ status } = {}) {
  let sql = `SELECT o.order_id, o.customer_ref, o.priority, o.status, o.delivery_date, o.created_at,
                    COUNT(l.line_id) AS line_count, CAST(SUM(l.requested_qty) AS SIGNED) AS requested_units,
                    CAST(SUM(l.fulfilled_qty) AS SIGNED) AS fulfilled_units, CAST(SUM(l.backordered_qty) AS SIGNED) AS backordered_units
             FROM customer_orders o JOIN order_lines l ON l.order_id = o.order_id`;
  const params = [];
  if (status) { sql += ' WHERE o.status = ?'; params.push(String(status).toUpperCase()); }
  return getAll(`${sql} GROUP BY o.order_id, o.customer_ref, o.priority, o.status, o.delivery_date, o.created_at ORDER BY o.order_id DESC`, params);
}

// Orders waiting for stock allocation, in priority-queue order
function queue() {
  return getAll(
    `SELECT o.order_id, o.customer_ref, o.priority, o.status, o.created_at,
            CAST(SUM(l.requested_qty - l.fulfilled_qty - l.allocated_qty) AS SIGNED) AS units_to_allocate
     FROM customer_orders o JOIN order_lines l ON l.order_id = o.order_id
     WHERE o.status IN ('CREATED', 'BACKORDERED')
     GROUP BY o.order_id, o.customer_ref, o.priority, o.status, o.created_at
     ORDER BY ${QUEUE_ORDER}`);
}

// Helpers
async function lockOrder(conn, id) {
  const order = await getOne('SELECT * FROM customer_orders WHERE order_id = ? FOR UPDATE', [Number(id)], conn);
  if (!order) throw new HttpError(404, 'Order not found');
  return order;
}

async function setStatus(conn, order, status, extra) {
  if (order.status === status) return;
  await runQuery('UPDATE customer_orders SET status = ? WHERE order_id = ?', [status, order.order_id], conn);
  await audit.record({ engine: 'E3', entityType: 'ORDER', entityId: order.order_id, action: 'STATUS_CHANGED',
    oldValue: { status: order.status }, newValue: { status, ...(extra || {}) } }, conn);
  order.status = status;
}

function requireStatus(order, allowed, action) {
  if (!allowed.includes(order.status)) {
    throw new HttpError(409, `Order ${order.order_id} is ${order.status}; ${action} needs ${allowed.join(' or ')}`);
  }
}

// UC07 Create order
async function createOrder({ customer_ref, priority, delivery_date, lines } = {}, user) {
  const ref = String(customer_ref || '').trim();
  if (!ref || ref.length > 100) throw new HttpError(400, 'customer_ref is required (max 100 characters)');
  const prio = priority === undefined || priority === null || priority === '' ? 3 : Number(priority);
  if (!Number.isInteger(prio) || prio < 1 || prio > 5) throw new HttpError(400, 'priority must be a whole number from 1 (low) to 5 (urgent)');
  if (delivery_date && !isDate(delivery_date)) throw new HttpError(400, 'delivery_date must be YYYY-MM-DD');
  if (!Array.isArray(lines) || !lines.length || lines.length > 100) throw new HttpError(400, 'lines must be a list of 1-100 { product_id, quantity }');
  const seen = new Set();
  for (const l of lines) {
    if (!isPositiveInt(l.product_id) || !isPositiveInt(l.quantity) || Number(l.quantity) > 100000) {
      throw new HttpError(400, 'Each line needs a valid product_id and a positive whole quantity');
    }
    if (seen.has(Number(l.product_id))) throw new HttpError(400, `Product ${l.product_id} appears twice; combine the lines`);
    seen.add(Number(l.product_id));
  }
  return withTransaction(async (conn) => {
    for (const l of lines) {
      if (!(await getOne('SELECT product_id FROM products WHERE product_id = ?', [Number(l.product_id)], conn))) {
        throw new HttpError(400, `Unknown product ${l.product_id}`);
      }
    }
    const id = await insertAndGetId('INSERT INTO customer_orders (customer_ref, priority, delivery_date, created_by) VALUES (?, ?, ?, ?)',
      [ref, prio, delivery_date || null, user.user_id], conn);
    for (const l of lines) {
      await runQuery('INSERT INTO order_lines (order_id, product_id, requested_qty) VALUES (?, ?, ?)', [id, Number(l.product_id), Number(l.quantity)], conn);
    }
    await audit.record({ engine: 'E3', entityType: 'ORDER', entityId: id, action: 'CREATED',
      newValue: { customer_ref: ref, priority: prio, status: 'CREATED', lines: lines.map((l) => ({ product_id: Number(l.product_id), quantity: Number(l.quantity) })) } }, conn);
    return getOrder(id, conn);
  });
}

// Allocation: availability check + FEFO pick list + reservation
async function allocateLocked(conn, order) {
  requireStatus(order, ['CREATED', 'BACKORDERED', 'PARTIALLY_FULFILLED'], 'allocation');
  // Lines in product order, so concurrent allocations lock stock rows in the same order
  const lines = await getAll('SELECT * FROM order_lines WHERE order_id = ? ORDER BY product_id FOR UPDATE', [order.order_id], conn);
  const created = [];
  for (const line of lines) {
    const need = line.requested_qty - line.fulfilled_qty - line.allocated_qty;
    if (need <= 0) continue;
    let remaining = need;
    for (const b of await e1.lockFreeBatchesFEFO(conn, line.product_id)) {
      if (remaining === 0) break;
      const take = Math.min(b.free_qty, remaining);
      const pickId = await insertAndGetId(
        'INSERT INTO pick_lists (order_id, line_id, product_id, bin_id, batch_id, pick_qty) VALUES (?, ?, ?, ?, ?, ?)',
        [order.order_id, line.line_id, line.product_id, b.bin_id, b.batch_id, take], conn);
      await e1.changeReservation(conn, line.product_id, b.batch_id, b.bin_id, take);
      created.push({ pick_id: pickId, line_id: line.line_id, product_id: line.product_id, batch_number: b.batch_number, location_code: b.location_code, qty: take });
      remaining -= take;
    }
    await runQuery('UPDATE order_lines SET allocated_qty = allocated_qty + ?, backordered_qty = ? WHERE line_id = ?',
      [need - remaining, remaining, line.line_id], conn);
  }
  const t = await getOne(
    `SELECT CAST(SUM(backordered_qty) AS SIGNED) AS backordered, CAST(SUM(allocated_qty) AS SIGNED) AS allocated
     FROM order_lines WHERE order_id = ?`, [order.order_id], conn);
  const status = t.backordered === 0 ? 'PICKING' : t.allocated > 0 ? 'PARTIALLY_FULFILLED' : 'BACKORDERED';
  if (created.length) {
    await audit.record({ engine: 'E3', entityType: 'ORDER', entityId: order.order_id, action: 'PICK_LIST_GENERATED', newValue: { picks: created } }, conn);
  }
  await setStatus(conn, order, status, { allocated_units: t.allocated, backordered_units: t.backordered });
  return { allocated_now: created.reduce((s, p) => s + p.qty, 0), backordered_units: t.backordered, picks: created };
}

async function allocate(id) {
  return withTransaction(async (conn) => {
    const order = await lockOrder(conn, id);
    const allocation = await allocateLocked(conn, order);
    return { ...(await getOrder(order.order_id, conn)), allocation };
  });
}

// Priority queue: take the most urgent waiting order and allocate it.
// Two workers must get two different orders. A single
// "ORDER BY ... LIMIT 1 FOR UPDATE SKIP LOCKED" does not do that: the sort
// cannot use the index, so InnoDB locks EVERY waiting order it reads before
// the LIMIT, and the second worker skips them all (defect found by
// TC-SYS-04). So: read the queue order without locks, then lock candidates
// one at a time by primary key, skipping any another worker holds.
async function processNext() {
  return withTransaction(async (conn) => {
    const candidates = await getAll(
      `SELECT o.order_id FROM customer_orders o WHERE o.status IN ('CREATED', 'BACKORDERED')
       ORDER BY ${QUEUE_ORDER} LIMIT 50`, [], conn);
    let next = null;
    for (const c of candidates) {
      next = await getOne(
        "SELECT order_id FROM customer_orders WHERE order_id = ? AND status IN ('CREATED', 'BACKORDERED') FOR UPDATE SKIP LOCKED",
        [c.order_id], conn);
      if (next) break;
    }
    if (!next) throw new HttpError(404, 'No orders waiting for allocation');
    const order = await lockOrder(conn, next.order_id);
    const allocation = await allocateLocked(conn, order);
    return { ...(await getOrder(order.order_id, conn)), allocation };
  });
}

// UC08 Pick (confirm picks; short picks release stock)
async function pick(id, { picks } = {}, user) {
  if (picks !== undefined && !Array.isArray(picks)) throw new HttpError(400, 'picks must be a list of { pick_id, picked_qty }');
  return withTransaction(async (conn) => {
    const order = await lockOrder(conn, id);
    requireStatus(order, ['PICKING', 'PARTIALLY_FULFILLED'], 'picking');
    const open = await getAll("SELECT * FROM pick_lists WHERE order_id = ? AND status = 'RESERVED' ORDER BY pick_id FOR UPDATE", [order.order_id], conn);
    if (!open.length) throw new HttpError(409, `Order ${order.order_id} has no open picks`);
    const given = new Map((picks || []).map((p) => [Number(p.pick_id), p.picked_qty]));
    for (const pid of given.keys()) if (!open.some((p) => p.pick_id === pid)) throw new HttpError(400, `Pick ${pid} is not an open pick of order ${order.order_id}`);
    let short = 0;
    for (const p of open) {
      if (picks && !given.has(p.pick_id)) continue; // not confirmed in this call
      const qty = given.has(p.pick_id) ? Number(given.get(p.pick_id)) : p.pick_qty;
      if (!Number.isInteger(qty) || qty < 0 || qty > p.pick_qty) throw new HttpError(400, `Pick ${p.pick_id}: picked_qty must be 0-${p.pick_qty}`);
      const missing = p.pick_qty - qty;
      if (missing > 0) {
        // Bin short / damaged: give the missing units back and backorder them
        await e1.changeReservation(conn, p.product_id, p.batch_id, p.bin_id, -missing);
        await runQuery('UPDATE order_lines SET allocated_qty = allocated_qty - ?, backordered_qty = backordered_qty + ? WHERE line_id = ?', [missing, missing, p.line_id], conn);
        short += missing;
      }
      if (qty === 0) {
        await runQuery("UPDATE pick_lists SET status = 'RELEASED', pick_qty = pick_qty WHERE pick_id = ?", [p.pick_id], conn);
      } else {
        await runQuery("UPDATE pick_lists SET status = 'PICKED', pick_qty = ?, picked_by = ?, picked_at = NOW() WHERE pick_id = ?", [qty, user.user_id, p.pick_id], conn);
      }
    }
    await audit.record({ engine: 'E3', entityType: 'ORDER', entityId: order.order_id, action: 'PICKED', newValue: { short_units: short } }, conn);
    if (short > 0 && order.status === 'PICKING') await setStatus(conn, order, 'PARTIALLY_FULFILLED', { short_units: short });
    return getOrder(order.order_id, conn);
  });
}

// UC08 Pack
async function pack(id) {
  return withTransaction(async (conn) => {
    const order = await lockOrder(conn, id);
    requireStatus(order, ['PICKING', 'PARTIALLY_FULFILLED'], 'packing');
    const c = await getOne(
      `SELECT SUM(status = 'RESERVED') AS reserved, SUM(status = 'PICKED') AS picked FROM pick_lists WHERE order_id = ?`, [order.order_id], conn);
    if (Number(c.reserved) > 0) throw new HttpError(409, `Order ${order.order_id} still has ${c.reserved} unconfirmed picks`);
    if (!Number(c.picked)) throw new HttpError(409, `Order ${order.order_id} has nothing picked to pack`);
    await setStatus(conn, order, 'PACKED');
    return getOrder(order.order_id, conn);
  });
}

// UC09 Dispatch: one STOCK_OUT per pick through E2, one transaction
async function dispatch(id, user) {
  return withTransaction(async (conn) => {
    const order = await lockOrder(conn, id);
    if (order.status !== 'PACKED') throw new HttpError(400, `Order ${order.order_id} is ${order.status}; only a PACKED order can be dispatched`);
    const picks = await getAll("SELECT * FROM pick_lists WHERE order_id = ? AND status = 'PICKED' ORDER BY bin_id, product_id, pick_id FOR UPDATE", [order.order_id], conn);
    const ledgerIds = [];
    let units = 0;
    for (const p of picks) {
      const r = await e2.applyTransaction(conn, {
        type: 'STOCK_OUT', product_id: p.product_id, bin_id: p.bin_id, batch_id: p.batch_id, quantity: p.pick_qty,
        reference_type: 'DISPATCH', reference_id: String(order.order_id), idempotency_key: `disp-${order.order_id}-pick-${p.pick_id}`,
      }, user, { consumeReservation: true });
      await runQuery("UPDATE pick_lists SET status = 'DISPATCHED', ledger_id = ? WHERE pick_id = ?", [r.ledger_id, p.pick_id], conn);
      await runQuery('UPDATE order_lines SET fulfilled_qty = fulfilled_qty + ?, allocated_qty = allocated_qty - ? WHERE line_id = ?', [p.pick_qty, p.pick_qty, p.line_id], conn);
      ledgerIds.push(r.ledger_id);
      units += p.pick_qty;
    }
    const dispatchId = await insertAndGetId('INSERT INTO dispatch_notes (order_id, dispatched_by, total_units) VALUES (?, ?, ?)', [order.order_id, user.user_id, units], conn);
    const back = await getOne('SELECT CAST(SUM(backordered_qty) AS SIGNED) AS n FROM order_lines WHERE order_id = ?', [order.order_id], conn);
    await audit.record({ engine: 'E3', entityType: 'DISPATCH_NOTE', entityId: dispatchId, action: 'CREATED',
      newValue: { order_id: order.order_id, units, ledger_ids: ledgerIds } }, conn);
    await setStatus(conn, order, back.n > 0 ? 'BACKORDERED' : 'DISPATCHED', { dispatch_id: dispatchId, backordered_units: back.n });
    const note = await getOne('SELECT * FROM dispatch_notes WHERE dispatch_id = ?', [dispatchId], conn);
    return { dispatch_id: dispatchId, dispatched_at: note.dispatched_at, order_id: order.order_id, status: order.status,
      units, backordered_units: back.n, ledger_ids: ledgerIds };
  });
}

// UC10 Return
async function createReturn(id, { line_id, quantity, reason, disposition } = {}, user) {
  if (!isPositiveInt(line_id)) throw new HttpError(400, 'line_id is required');
  if (!isPositiveInt(quantity)) throw new HttpError(400, 'quantity must be a positive whole number');
  const why = String(reason || '').trim();
  if (why.length < 3) throw new HttpError(400, 'reason is required');
  const disp = String(disposition || '').toUpperCase();
  if (!DISPOSITIONS.includes(disp)) throw new HttpError(400, `disposition must be one of: ${DISPOSITIONS.join(', ')}`);
  return withTransaction(async (conn) => {
    const order = await lockOrder(conn, id);
    const line = await getOne('SELECT * FROM order_lines WHERE line_id = ? AND order_id = ? FOR UPDATE', [Number(line_id), order.order_id], conn);
    if (!line) throw new HttpError(400, `Line ${line_id} is not on order ${order.order_id}`);
    const qty = Number(quantity);
    if (line.returned_qty + qty > line.fulfilled_qty) {
      throw new HttpError(422, `Cannot return ${qty}: line ${line.line_id} dispatched ${line.fulfilled_qty}, already returned ${line.returned_qty}`);
    }
    // The batch the goods were shipped from (latest dispatched pick of the line)
    const shipped = await getOne("SELECT * FROM pick_lists WHERE line_id = ? AND status = 'DISPATCHED' ORDER BY pick_id DESC LIMIT 1", [line.line_id], conn);
    const batch = await getOne('SELECT batch_id, bin_id FROM batches WHERE batch_id = ?', [shipped.batch_id], conn);
    const returnId = await insertAndGetId(
      'INSERT INTO order_returns (order_id, line_id, product_id, batch_id, quantity, reason, disposition, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [order.order_id, line.line_id, line.product_id, batch.batch_id, qty, why.slice(0, 255), disp, user.user_id], conn);
    let ledgerId = null;
    if (disp === 'RESTOCK') {
      const r = await e2.applyTransaction(conn, { type: 'RETURN', product_id: line.product_id, bin_id: batch.bin_id, batch_id: batch.batch_id,
        quantity: qty, reference_type: 'RETURN', reference_id: String(returnId), reason: why, idempotency_key: `ret-${returnId}` }, user);
      ledgerId = r.ledger_id;
      await runQuery('UPDATE order_returns SET ledger_id = ? WHERE return_id = ?', [ledgerId, returnId], conn);
    }
    await runQuery('UPDATE order_lines SET returned_qty = returned_qty + ? WHERE line_id = ?', [qty, line.line_id], conn);
    await audit.record({ engine: 'E3', entityType: 'RETURN', entityId: returnId, action: 'CREATED',
      newValue: { order_id: order.order_id, line_id: line.line_id, quantity: qty, disposition: disp, reason: why, ledger_id: ledgerId } }, conn);
    if (order.status === 'DISPATCHED') await setStatus(conn, order, 'RETURNED', { return_id: returnId });
    const ret = await getOne('SELECT * FROM order_returns WHERE return_id = ?', [returnId], conn);
    return { ...ret, order_status: order.status };
  });
}

// Cancel (releases every reservation of an undispatched order)
async function cancel(id) {
  return withTransaction(async (conn) => {
    const order = await lockOrder(conn, id);
    requireStatus(order, ['CREATED', 'PICKING', 'PARTIALLY_FULFILLED', 'BACKORDERED', 'PACKED'], 'cancelling');
    const shipped = await getOne('SELECT CAST(SUM(fulfilled_qty) AS SIGNED) AS n FROM order_lines WHERE order_id = ?', [order.order_id], conn);
    if (shipped.n > 0) throw new HttpError(409, `Order ${order.order_id} has dispatched goods and cannot be cancelled`);
    const held = await getAll("SELECT * FROM pick_lists WHERE order_id = ? AND status IN ('RESERVED', 'PICKED') ORDER BY bin_id, product_id FOR UPDATE", [order.order_id], conn);
    for (const p of held) {
      await e1.changeReservation(conn, p.product_id, p.batch_id, p.bin_id, -p.pick_qty);
      await runQuery("UPDATE pick_lists SET status = 'RELEASED' WHERE pick_id = ?", [p.pick_id], conn);
    }
    await runQuery('UPDATE order_lines SET allocated_qty = 0, backordered_qty = 0 WHERE order_id = ?', [order.order_id], conn);
    await setStatus(conn, order, 'CANCELLED', { released_units: held.reduce((s, p) => s + p.pick_qty, 0) });
    return getOrder(order.order_id, conn);
  });
}

module.exports = { getOrder, listOrders, queue, createOrder, allocate, processNext, pick, pack, dispatch, createReturn, cancel };
