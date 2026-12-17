// ====================================================================
// E1 - Goods receipt (FR4, UC03, UC05): suppliers, purchase orders,
// ASNs and GRNs. Sprint 1 4.14: "E1 assigns bin and batch ... E2
// validates, writes ledger entry, updates balance in one transaction."
// A GRN is one MySQL transaction: lock PO -> per accepted line create the
// batch (E1) and STOCK_IN it through E2 -> update PO lines and status ->
// discrepancy alert (E4) for rejected goods -> audit rows (E4).
// PO states: DRAFT -> SENT -> PARTIALLY_RECEIVED -> RECEIVED -> CLOSED
// ====================================================================
const { getAll, getOne, insertAndGetId, runQuery, withTransaction } = require('../../db/init');
const { HttpError } = require('../../core/errors');
const { isDate, isPositiveInt } = require('./constants');
const batches = require('./batches.service');
const audit = require('../e4-audit/audit.service');
const alerts = require('../e4-audit/alerts.service');

const isNonNegInt = (v) => Number.isInteger(Number(v)) && Number(v) >= 0 && v !== '' && v !== null;

// Suppliers
const listSuppliers = () => getAll('SELECT * FROM suppliers ORDER BY name');

async function createSupplier({ name, contact }) {
  name = String(name || '').trim();
  if (!name || name.length > 150) throw new HttpError(400, 'Supplier name is required (max 150 characters)');
  try {
    const id = await insertAndGetId('INSERT INTO suppliers (name, contact) VALUES (?, ?)', [name, contact || null]);
    await audit.record({ engine: 'E1', entityType: 'SUPPLIER', entityId: id, action: 'CREATED', newValue: { name } });
    return getOne('SELECT * FROM suppliers WHERE supplier_id = ?', [id]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, `Supplier "${name}" already exists`);
    throw err;
  }
}

// Purchase orders
async function getPO(id, conn) {
  const po = await getOne(
    `SELECT po.*, s.name AS supplier_name, u.username AS created_by_name
     FROM purchase_orders po JOIN suppliers s ON s.supplier_id = po.supplier_id JOIN users u ON u.user_id = po.created_by
     WHERE po.po_id = ?`, [Number(id)], conn);
  if (!po) throw new HttpError(404, 'Purchase order not found');
  po.lines = await getAll(
    `SELECT l.*, p.sku, p.name AS product_name, p.unit, p.storage_type, p.is_perishable
     FROM po_lines l JOIN products p ON p.product_id = l.product_id WHERE l.po_id = ? ORDER BY l.line_id`, [po.po_id], conn);
  po.asns = await getAll('SELECT * FROM asns WHERE po_id = ? ORDER BY asn_id', [po.po_id], conn);
  po.grns = await getAll(
    `SELECT g.*, u.username AS inspected_by_name FROM grns g JOIN asns a ON a.asn_id = g.asn_id
     JOIN users u ON u.user_id = g.inspected_by WHERE a.po_id = ? ORDER BY g.grn_id`, [po.po_id], conn);
  return po;
}

function listPOs({ status } = {}) {
  let sql = `SELECT po.po_id, po.status, po.notes, po.created_at, s.name AS supplier_name,
                    COUNT(l.line_id) AS line_count, CAST(SUM(l.ordered_qty) AS SIGNED) AS ordered_units,
                    CAST(SUM(l.received_qty) AS SIGNED) AS received_units
             FROM purchase_orders po JOIN suppliers s ON s.supplier_id = po.supplier_id
             LEFT JOIN po_lines l ON l.po_id = po.po_id`;
  const params = [];
  if (status) { sql += ' WHERE po.status = ?'; params.push(String(status).toUpperCase()); }
  return getAll(`${sql} GROUP BY po.po_id, po.status, po.notes, po.created_at, s.name ORDER BY po.po_id DESC`, params);
}

async function createPO({ supplier_id, notes, lines } = {}, user) {
  if (!isPositiveInt(supplier_id)) throw new HttpError(400, 'supplier_id is required');
  if (!Array.isArray(lines) || !lines.length || lines.length > 100) throw new HttpError(400, 'lines must be a list of 1-100 { product_id, ordered_qty }');
  const seen = new Set();
  for (const l of lines) {
    if (!isPositiveInt(l.product_id) || !isPositiveInt(l.ordered_qty) || Number(l.ordered_qty) > 1000000) {
      throw new HttpError(400, 'Each line needs a product_id and a positive ordered_qty');
    }
    if (seen.has(Number(l.product_id))) throw new HttpError(400, `Product ${l.product_id} appears twice; combine the lines`);
    seen.add(Number(l.product_id));
  }
  return withTransaction(async (conn) => {
    const supplier = await getOne('SELECT * FROM suppliers WHERE supplier_id = ?', [Number(supplier_id)], conn);
    if (!supplier) throw new HttpError(400, `Unknown supplier ${supplier_id}`);
    if (supplier.status !== 'ACTIVE') throw new HttpError(422, `Supplier ${supplier.name} is ${supplier.status}`);
    const poId = await insertAndGetId('INSERT INTO purchase_orders (supplier_id, notes, created_by) VALUES (?, ?, ?)',
      [supplier.supplier_id, notes ? String(notes).slice(0, 255) : null, user.user_id], conn);
    for (const l of lines) {
      const p = await getOne('SELECT product_id FROM products WHERE product_id = ?', [Number(l.product_id)], conn);
      if (!p) throw new HttpError(400, `Unknown product ${l.product_id}`);
      await runQuery('INSERT INTO po_lines (po_id, product_id, ordered_qty) VALUES (?, ?, ?)', [poId, p.product_id, Number(l.ordered_qty)], conn);
    }
    await audit.record({ engine: 'E1', entityType: 'PURCHASE_ORDER', entityId: poId, action: 'CREATED',
      newValue: { supplier: supplier.name, status: 'DRAFT', lines: lines.map((l) => ({ product_id: Number(l.product_id), ordered_qty: Number(l.ordered_qty) })) } }, conn);
    return getPO(poId, conn);
  });
}

async function setPOStatus(conn, po, status, extra) {
  await runQuery('UPDATE purchase_orders SET status = ? WHERE po_id = ?', [status, po.po_id], conn);
  await audit.record({ engine: 'E1', entityType: 'PURCHASE_ORDER', entityId: po.po_id, action: 'STATUS_CHANGED',
    oldValue: { status: po.status }, newValue: { status, ...(extra || {}) } }, conn);
}

const lockPO = async (conn, id) => {
  const po = await getOne('SELECT * FROM purchase_orders WHERE po_id = ? FOR UPDATE', [Number(id)], conn);
  if (!po) throw new HttpError(404, 'Purchase order not found');
  return po;
};

async function sendPO(id) {
  return withTransaction(async (conn) => {
    const po = await lockPO(conn, id);
    if (po.status !== 'DRAFT') throw new HttpError(409, `PO ${po.po_id} is ${po.status}; only a DRAFT PO can be sent`);
    await setPOStatus(conn, po, 'SENT');
    return getPO(po.po_id, conn);
  });
}

async function closePO(id) {
  return withTransaction(async (conn) => {
    const po = await lockPO(conn, id);
    if (po.status !== 'RECEIVED') throw new HttpError(409, `PO ${po.po_id} is ${po.status}; only a fully RECEIVED PO can be closed`);
    await setPOStatus(conn, po, 'CLOSED');
    return getPO(po.po_id, conn);
  });
}

// ASN
async function createASN(poId, { expected_date } = {}) {
  if (!isDate(expected_date)) throw new HttpError(400, 'expected_date must be YYYY-MM-DD');
  return withTransaction(async (conn) => {
    const po = await lockPO(conn, poId);
    if (!['SENT', 'PARTIALLY_RECEIVED'].includes(po.status)) {
      throw new HttpError(409, `PO ${po.po_id} is ${po.status}; an ASN needs a SENT or PARTIALLY_RECEIVED PO`);
    }
    const asnId = await insertAndGetId('INSERT INTO asns (po_id, expected_date) VALUES (?, ?)', [po.po_id, expected_date], conn);
    await audit.record({ engine: 'E1', entityType: 'ASN', entityId: asnId, action: 'CREATED', newValue: { po_id: po.po_id, expected_date } }, conn);
    return getOne('SELECT * FROM asns WHERE asn_id = ?', [asnId], conn);
  });
}

async function arriveASN(asnId, { actual_date } = {}) {
  if (actual_date && !isDate(actual_date)) throw new HttpError(400, 'actual_date must be YYYY-MM-DD');
  return withTransaction(async (conn) => {
    const asn = await getOne('SELECT * FROM asns WHERE asn_id = ? FOR UPDATE', [Number(asnId)], conn);
    if (!asn) throw new HttpError(404, 'ASN not found');
    if (asn.status !== 'EXPECTED') throw new HttpError(409, `ASN ${asn.asn_id} is already ${asn.status}`);
    await runQuery("UPDATE asns SET status = 'ARRIVED', actual_date = COALESCE(?, CURDATE()) WHERE asn_id = ?", [actual_date || null, asn.asn_id], conn);
    await audit.record({ engine: 'E1', entityType: 'ASN', entityId: asn.asn_id, action: 'ARRIVED', newValue: { actual_date: actual_date || 'today' } }, conn);
    return getOne('SELECT * FROM asns WHERE asn_id = ?', [asn.asn_id], conn);
  });
}

// GRN: inspection + put-away + stock-in
// lines: [{ po_line_id, accepted_qty, rejected_qty, batch_number,
//           manufacture_date?, expiry_date?, bin_id }]
async function createGRN(asnId, { lines, notes } = {}, user) {
  if (!Array.isArray(lines) || !lines.length) throw new HttpError(400, 'lines must list at least one inspected PO line');
  for (const l of lines) {
    if (!isPositiveInt(l.po_line_id)) throw new HttpError(400, 'Each GRN line needs po_line_id');
    if (!isNonNegInt(l.accepted_qty ?? 0) || !isNonNegInt(l.rejected_qty ?? 0)) throw new HttpError(400, 'accepted_qty and rejected_qty must be whole numbers >= 0');
    if (Number(l.accepted_qty || 0) + Number(l.rejected_qty || 0) === 0) throw new HttpError(400, `PO line ${l.po_line_id}: nothing accepted or rejected`);
    if (Number(l.accepted_qty || 0) > 0 && (!l.batch_number || !isPositiveInt(l.bin_id))) {
      throw new HttpError(400, `PO line ${l.po_line_id}: accepted goods need batch_number and bin_id for put-away`);
    }
  }
  // Lazy require: E2 depends on E1, so load it at call time
  const e2 = require('../e2-transaction/transactions.service');

  return withTransaction(async (conn) => {
    const asn = await getOne('SELECT * FROM asns WHERE asn_id = ? FOR UPDATE', [Number(asnId)], conn);
    if (!asn) throw new HttpError(404, 'ASN not found');
    if (asn.status !== 'ARRIVED') throw new HttpError(409, `ASN ${asn.asn_id} is ${asn.status}; goods must have ARRIVED before a GRN`);
    const po = await lockPO(conn, asn.po_id);
    if (!['SENT', 'PARTIALLY_RECEIVED'].includes(po.status)) throw new HttpError(409, `PO ${po.po_id} is ${po.status}`);

    let accepted = 0;
    let rejected = 0;
    for (const l of lines) { accepted += Number(l.accepted_qty || 0); rejected += Number(l.rejected_qty || 0); }
    const result = rejected === 0 ? 'ACCEPT' : accepted === 0 ? 'REJECT' : 'PARTIAL';
    const grnId = await insertAndGetId('INSERT INTO grns (asn_id, inspected_by, inspection_result, notes) VALUES (?, ?, ?, ?)',
      [asn.asn_id, user.user_id, result, notes ? String(notes).slice(0, 255) : null], conn);

    for (const l of lines) {
      const line = await getOne('SELECT l.*, p.sku FROM po_lines l JOIN products p ON p.product_id = l.product_id WHERE l.line_id = ? AND l.po_id = ? FOR UPDATE',
        [Number(l.po_line_id), po.po_id], conn);
      if (!line) throw new HttpError(400, `PO line ${l.po_line_id} is not on PO ${po.po_id}`);
      const acc = Number(l.accepted_qty || 0);
      const rej = Number(l.rejected_qty || 0);
      if (line.received_qty + acc > line.ordered_qty) {
        throw new HttpError(422, `Over-receipt on ${line.sku}: ordered ${line.ordered_qty}, already received ${line.received_qty}, accepting ${acc}`);
      }
      let batchId = null;
      let ledgerId = null;
      if (acc > 0) {
        const batch = await batches.create({ product_id: line.product_id, batch_number: l.batch_number, bin_id: l.bin_id,
          manufacture_date: l.manufacture_date || undefined, expiry_date: l.expiry_date || undefined }, conn);
        batchId = batch.batch_id;
        const txn = await e2.applyTransaction(conn, { type: 'STOCK_IN', product_id: line.product_id, bin_id: batch.bin_id, batch_id: batchId,
          quantity: acc, reference_type: 'GRN', reference_id: String(grnId), idempotency_key: `grn-${grnId}-line-${line.line_id}` }, user);
        ledgerId = txn.ledger_id;
      }
      await runQuery('UPDATE po_lines SET received_qty = received_qty + ?, rejected_qty = rejected_qty + ? WHERE line_id = ?', [acc, rej, line.line_id], conn);
      await runQuery('INSERT INTO grn_lines (grn_id, po_line_id, accepted_qty, rejected_qty, batch_id, ledger_id) VALUES (?, ?, ?, ?, ?, ?)',
        [grnId, line.line_id, acc, rej, batchId, ledgerId], conn);
      if (rej > 0) {
        await alerts.raise({ type: 'DISCREPANCY', productId: line.product_id, key: `DISC:GRN${grnId}:L${line.line_id}`,
          message: `GRN ${grnId}: ${rej} of ${acc + rej} ${line.sku} rejected at inspection (PO ${po.po_id})` }, conn);
      }
    }

    await runQuery("UPDATE asns SET status = 'RECEIVED' WHERE asn_id = ?", [asn.asn_id], conn);
    const open = await getOne('SELECT COUNT(*) AS n FROM po_lines WHERE po_id = ? AND received_qty < ordered_qty', [po.po_id], conn);
    const newStatus = open.n === 0 ? 'RECEIVED' : 'PARTIALLY_RECEIVED';
    if (newStatus !== po.status) await setPOStatus(conn, po, newStatus, { grn_id: grnId });
    await audit.record({ engine: 'E1', entityType: 'GRN', entityId: grnId, action: 'CREATED',
      newValue: { asn_id: asn.asn_id, po_id: po.po_id, inspection_result: result, accepted, rejected } }, conn);

    const grn = await getOne('SELECT * FROM grns WHERE grn_id = ?', [grnId], conn);
    grn.lines = await getAll('SELECT * FROM grn_lines WHERE grn_id = ? ORDER BY grn_line_id', [grnId], conn);
    grn.po_status = newStatus;
    return grn;
  });
}

module.exports = { listSuppliers, createSupplier, listPOs, getPO, createPO, sendPO, closePO, createASN, arriveASN, createGRN };
