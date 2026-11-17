const { getAll, getOne, insertAndGetId, runQuery, save } = require('../../db/init');
const { HttpError } = require('../../core/errors');
const inventory = require('../inventory/service');

function list() {
  return getAll(`
    SELECT c.*, COUNT(p.id) AS product_count
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id
    ORDER BY c.name
  `);
}

function get(id) {
  const category = getOne('SELECT * FROM categories WHERE id = ?', [Number(id)]);
  if (!category) throw new HttpError(404, 'Category not found');
  return category;
}

function uniqueGuard(err, name) {
  if (err.message && err.message.includes('UNIQUE')) {
    return new HttpError(409, `Category "${name}" already exists`);
  }
  return new HttpError(400, err.message);
}

function create({ name, description }) {
  if (!name) throw new HttpError(400, 'Name is required');
  try {
    const id = insertAndGetId('INSERT INTO categories (name, description) VALUES (?, ?)', [name, description || null]);
    save();
    return get(id);
  } catch (err) {
    throw uniqueGuard(err, name);
  }
}

function update(id, { name, description }) {
  const existing = get(id);
  try {
    runQuery('UPDATE categories SET name = ?, description = ? WHERE id = ?', [
      name || existing.name,
      description !== undefined ? description : existing.description,
      existing.id,
    ]);
    save();
    return get(existing.id);
  } catch (err) {
    throw uniqueGuard(err, name);
  }
}

function remove(id) {
  const existing = get(id);
  // Cross-engine call: products belong to the Inventory engine.
  inventory.unassignCategory(existing.id);
  runQuery('DELETE FROM categories WHERE id = ?', [existing.id]);
  save();
}

module.exports = { list, get, create, update, remove };
