// ====================================================================
// E4 - Append-only audit trail (Sprint 1 4.18, FR9, UC traceability)
// record() only ever INSERTs. Called by the other engines inside their own
// MySQL transaction (pass `conn`), so an audit row commits or rolls back
// together with the change it describes. The correlation_id and user come
// from the request context (core/context.js).
// ====================================================================
const { getAll, runQuery } = require('../../db/init');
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

async function query({ entity_type, entity_id, engine, action, correlation_id, from, to, limit } = {}) {
  let sql = `SELECT a.*, u.username FROM audit_log a LEFT JOIN users u ON u.user_id = a.user_id WHERE 1=1`;
  const params = [];
  if (entity_type) { sql += ' AND a.entity_type = ?'; params.push(String(entity_type).toUpperCase()); }
  if (entity_id) { sql += ' AND a.entity_id = ?'; params.push(String(entity_id)); }
  if (engine) { sql += ' AND a.engine = ?'; params.push(String(engine).toUpperCase()); }
  if (action) { sql += ' AND a.action = ?'; params.push(String(action).toUpperCase()); }
  if (correlation_id) { sql += ' AND a.correlation_id = ?'; params.push(String(correlation_id)); }
  if (from) { sql += ' AND a.created_at >= ?'; params.push(from); }
  if (to) { sql += ' AND a.created_at < DATE_ADD(?, INTERVAL 1 DAY)'; params.push(to); }
  sql += ' ORDER BY a.log_id DESC LIMIT ?';
  params.push(Math.min(Math.max(Number(limit) || 100, 1), 1000));
  return (await getAll(sql, params)).map(parse);
}

module.exports = { record, query };
