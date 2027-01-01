// ====================================================================
// E4 - Alerts. E1 decides WHEN stock is low / expiring and calls raise()
// or resolve() (E1 -> E4 alert events, Sprint 1 4.12). Each alert has an
// open_key; INSERT IGNORE on its UNIQUE index means the same open alert is
// never raised twice, even by concurrent requests.
// ====================================================================
const { getAll, getOne, runQuery } = require('../../db/init');
const { parsePage } = require('../../core/pagination');
const audit = require('./audit.service');

const SEVERITY = { LOW_STOCK: 'WARNING', OUT_OF_STOCK: 'CRITICAL', EXPIRY_SOON: 'WARNING', EXPIRED: 'CRITICAL', DISCREPANCY: 'WARNING' };

async function raise({ type, productId = null, batchId = null, message, key }, conn) {
  const res = await runQuery(
    `INSERT IGNORE INTO alerts (alert_type, severity, product_id, batch_id, message, open_key)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [type, SEVERITY[type], productId, batchId, message.slice(0, 255), key],
    conn
  );
  if (res.affectedRows === 1) {
    await audit.record({ engine: 'E4', entityType: 'ALERT', entityId: res.insertId, action: 'ALERT_RAISED',
      newValue: { type, productId, batchId, message } }, conn);
  }
  return res.affectedRows === 1;
}

// Resolve open alerts whose open_key matches one of `keys`
async function resolve(keys, conn) {
  if (!keys.length) return 0;
  const rows = await getAll(`SELECT alert_id, alert_type, open_key FROM alerts WHERE open_key IN (${keys.map(() => '?').join(',')})`, keys, conn);
  if (!rows.length) return 0;
  await runQuery(
    `UPDATE alerts SET status = 'RESOLVED', open_key = NULL, resolved_at = NOW() WHERE alert_id IN (${rows.map(() => '?').join(',')})`,
    rows.map((r) => r.alert_id),
    conn
  );
  for (const r of rows) {
    await audit.record({ engine: 'E4', entityType: 'ALERT', entityId: r.alert_id, action: 'ALERT_RESOLVED', oldValue: { type: r.alert_type } }, conn);
  }
  return rows.length;
}

async function list({ status, type, product_id, limit, offset } = {}) {
  const page = parsePage({ limit, offset }, { max: 500, fallback: 500, always: true });
  let where = ' WHERE 1=1';
  const params = [];
  if (status) { where += ' AND a.status = ?'; params.push(String(status).toUpperCase()); }
  if (type) { where += ' AND a.alert_type = ?'; params.push(String(type).toUpperCase()); }
  if (product_id) { where += ' AND a.product_id = ?'; params.push(Number(product_id)); }
  const total = (await getOne(`SELECT COUNT(*) AS n FROM alerts a${where}`, params)).n;
  const rows = await getAll(
    `SELECT a.*, p.sku, p.name AS product_name, b.batch_number
     FROM alerts a LEFT JOIN products p ON p.product_id = a.product_id
     LEFT JOIN batches b ON b.batch_id = a.batch_id${where}
     ORDER BY a.status = 'OPEN' DESC, FIELD(a.severity, 'CRITICAL', 'WARNING', 'INFO'), a.alert_id DESC LIMIT ? OFFSET ?`,
    [...params, page.limit, page.offset]);
  return { rows, total };
}

module.exports = { raise, resolve, list };
