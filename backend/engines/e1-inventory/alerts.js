// ====================================================================
// E1 -> E4 alert events (Sprint 1 4.12): E1 owns the stock rules that
// decide when an alert is due; E4 (alerts.service) stores and resolves it.
//   evaluateStock(conn, productId) - called by E2 inside every committed
//     stock transaction, so the alert state commits with the stock change
//   scanExpiry() - expiry alerts per batch; run at startup and before the
//     alert list is shown
// ====================================================================
const { getAll, getOne } = require('../../db/init');
const alerts = require('../e4-audit/alerts.service');
const { EXPIRY_ALERT_DAYS } = require('./constants');

async function evaluateStock(conn, productId) {
  const p = await getOne(
    `SELECT p.product_id, p.sku, p.name, p.unit, p.reorder_level,
            CAST(COALESCE(SUM(s.available_qty), 0) AS SIGNED) AS on_hand
     FROM products p LEFT JOIN stock_balance s ON s.product_id = p.product_id
     WHERE p.product_id = ? GROUP BY p.product_id, p.sku, p.name, p.unit, p.reorder_level`,
    [productId], conn);
  if (!p) return;
  const low = `LOW:${p.product_id}`;
  const out = `OUT:${p.product_id}`;
  if (p.on_hand === 0) {
    await alerts.resolve([low], conn);
    await alerts.raise({ type: 'OUT_OF_STOCK', productId: p.product_id, key: out,
      message: `${p.sku} ${p.name} is out of stock (reorder level ${p.reorder_level} ${p.unit})` }, conn);
  } else if (p.on_hand <= p.reorder_level) {
    await alerts.resolve([out], conn);
    await alerts.raise({ type: 'LOW_STOCK', productId: p.product_id, key: low,
      message: `${p.sku} ${p.name} low: ${p.on_hand} ${p.unit} on hand, reorder level ${p.reorder_level}` }, conn);
  } else {
    await alerts.resolve([low, out], conn);
  }
}

async function scanAllStock(conn) {
  for (const { product_id: id } of await getAll('SELECT product_id FROM products', [], conn)) await evaluateStock(conn, id);
}

async function scanExpiry(conn) {
  const rows = await getAll(
    `SELECT b.batch_id, b.batch_number, b.expiry_date, p.product_id, p.sku, p.name, p.unit,
            CAST(COALESCE(SUM(v.qty), 0) AS SIGNED) AS qty,
            DATEDIFF(b.expiry_date, CURDATE()) AS days
     FROM batches b JOIN products p ON p.product_id = b.product_id
     LEFT JOIN v_batch_stock v ON v.batch_id = b.batch_id
     WHERE b.expiry_date IS NOT NULL
     GROUP BY b.batch_id, b.batch_number, b.expiry_date, p.product_id, p.sku, p.name, p.unit`, [], conn);
  for (const b of rows) {
    const soon = `SOON:${b.batch_id}`;
    const exp = `EXP:${b.batch_id}`;
    if (b.qty <= 0) {
      await alerts.resolve([soon, exp], conn);
    } else if (b.days < 0) {
      await alerts.resolve([soon], conn);
      await alerts.raise({ type: 'EXPIRED', productId: b.product_id, batchId: b.batch_id, key: exp,
        message: `Batch ${b.batch_number} (${b.sku}) expired on ${b.expiry_date}: ${b.qty} ${b.unit} must be written off` }, conn);
    } else if (b.days <= EXPIRY_ALERT_DAYS) {
      await alerts.resolve([exp], conn);
      await alerts.raise({ type: 'EXPIRY_SOON', productId: b.product_id, batchId: b.batch_id, key: soon,
        message: `Batch ${b.batch_number} (${b.sku}) expires ${b.expiry_date}: ${b.qty} ${b.unit} left` }, conn);
    } else {
      await alerts.resolve([soon, exp], conn);
    }
  }
}

module.exports = { evaluateStock, scanAllStock, scanExpiry };
