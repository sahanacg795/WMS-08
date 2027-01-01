// ====================================================================
// E4 - Append-only audit trail (Sprint 1 4.18, FR9, UC traceability)
// record() only ever INSERTs. Called by the other engines inside their own
// MySQL transaction (pass `conn`), so an audit row commits or rolls back
// together with the change it describes. The correlation_id and user come
// from the request context (core/context.js).
// ====================================================================
const { getAll, runQuery, getOne } = require('../../db/init');
const { parsePage } = require('../../core/pagination');
const { current } = require('../../core/context');

const ENGINES = new Set(['E1', 'E2', 'E3', 'E4']);
const json = (v) => (v === undefined || v === null ? null : JSON.stringify(v));

async function record({ engine, entityType, entityId, action, oldValue, newValue, userId }, conn) {
  if (!ENGINES.has(engine)) throw new Error(`audit.record: unknown engine ${engine}`);
  const ctx = current();
  await runQuery(
    `INSERT INTO audit_log (engine, entity_type, entity_id, action, old_value, new_value, user_id, correlation_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [engine, entityType, entityId === undefined || entityId === null ? null : String(entityId), action,
      json(oldValue), json(newValue), userId !== undefined ? userId : ctx.userId, ctx.correlationId],
    conn
  );
}

const parse = (row) => ({
  ...row,
  old_value: row.old_value ? JSON.parse(row.old_value) : null,
  new_value: row.new_value ? JSON.parse(row.new_value) : null,
});

async function query({ entity_type, entity_id, engine, action, correlation_id, from, to, limit, offset } = {}) {
  const page = parsePage({ limit, offset }, { max: 1000, always: true });
  let where = ' WHERE 1=1';
  const params = [];
  if (entity_type) { where += ' AND a.entity_type = ?'; params.push(String(entity_type).toUpperCase()); }
  if (entity_id) { where += ' AND a.entity_id = ?'; params.push(String(entity_id)); }
  if (engine) { where += ' AND a.engine = ?'; params.push(String(engine).toUpperCase()); }
  if (action) { where += ' AND a.action = ?'; params.push(String(action).toUpperCase()); }
  if (correlation_id) { where += ' AND a.correlation_id = ?'; params.push(String(correlation_id)); }
  if (from) { where += ' AND a.created_at >= ?'; params.push(from); }
  if (to) { where += ' AND a.created_at < DATE_ADD(?, INTERVAL 1 DAY)'; params.push(to); }
  const total = (await getOne(`SELECT COUNT(*) AS n FROM audit_log a${where}`, params)).n;
  const rows = await getAll(
    `SELECT a.*, u.username FROM audit_log a LEFT JOIN users u ON u.user_id = a.user_id${where}
     ORDER BY a.log_id DESC LIMIT ? OFFSET ?`, [...params, page.limit, page.offset]);
  return { rows: rows.map(parse), total };
}

module.exports = { record, query };
