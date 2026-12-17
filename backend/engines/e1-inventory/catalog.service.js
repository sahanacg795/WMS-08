// E1 - Grocery categories (product classification, FR1)
const { getAll, getOne, insertAndGetId, runQuery } = require('../../db/init');
const { HttpError } = require('../../core/errors');
const audit = require('../e4-audit/audit.service');

const SELECT = 'SELECT c.category_id AS id, c.category_id, c.name, c.description FROM categories c';

function list() {
  return getAll(`
    SELECT c.category_id AS id, c.category_id, c.name, c.description, COUNT(p.product_id) AS product_count
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.category_id
    GROUP BY c.category_id, c.name, c.description
    ORDER BY c.name`);
}

async function get(id) {
  const category = await getOne(`${SELECT} WHERE c.category_id = ?`, [Number(id)]);
  if (!category) throw new HttpError(404, 'Category not found');
  return category;
}

const dup = (err, name) => (err.code === 'ER_DUP_ENTRY' ? new HttpError(409, `Category "${name}" already exists`) : err);

async function create({ name, description }) {
  name = String(name || '').trim();
  if (!name) throw new HttpError(400, 'Name is required');
  try {
    const id = await insertAndGetId('INSERT INTO categories (name, description) VALUES (?, ?)', [name, description || null]);
    await audit.record({ engine: 'E1', entityType: 'CATEGORY', entityId: id, action: 'CREATED', newValue: { name } });
    return get(id);
  } catch (err) {
    throw dup(err, name);
  }
}

async function update(id, { name, description }) {
  const existing = await get(id);
  try {
    await runQuery('UPDATE categories SET name = ?, description = ? WHERE category_id = ?', [
      (name && String(name).trim()) || existing.name,
      description !== undefined ? description : existing.description,
      existing.category_id,
    ]);
    return get(existing.category_id);
  } catch (err) {
    throw dup(err, name);
  }
}

// Products keep existing; FK ON DELETE SET NULL un-assigns them in the same statement.
async function remove(id) {
  const existing = await get(id);
  await runQuery('DELETE FROM categories WHERE category_id = ?', [existing.category_id]);
  await audit.record({ engine: 'E1', entityType: 'CATEGORY', entityId: existing.category_id, action: 'DELETED', oldValue: { name: existing.name } });
}

module.exports = { list, get, create, update, remove };
