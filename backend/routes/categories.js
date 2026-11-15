const { Router } = require('express');
const { getAll, getOne, insertAndGetId, runQuery, save } = require('../db/init');
const router = Router();

// ── GET /api/categories — List all ──────────────────────────
router.get('/', (_req, res) => {
  const categories = getAll(`
    SELECT c.*, COUNT(p.id) AS product_count
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id
    ORDER BY c.name
  `);
  res.json(categories);
});

// ── GET /api/categories/:id — Get single category ───────────
router.get('/:id', (req, res) => {
  const category = getOne('SELECT * FROM categories WHERE id = ?', [Number(req.params.id)]);
  if (!category) {
    return res.status(404).json({ error: 'Category not found' });
  }
  res.json(category);
});

// ── POST /api/categories — Create a new category ────────────
router.post('/', (req, res) => {
  const { name, description } = req.body;

  if (!name) {
    return res.status(400).json({ error: 'Name is required' });
  }

  try {
    const id = insertAndGetId('INSERT INTO categories (name, description) VALUES (?, ?)', [name, description || null]);
    save();
    const category = getOne('SELECT * FROM categories WHERE id = ?', [id]);
    res.status(201).json(category);
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(409).json({ error: `Category "${name}" already exists` });
    }
    res.status(400).json({ error: err.message });
  }
});

// ── PUT /api/categories/:id — Update a category ─────────────
router.put('/:id', (req, res) => {
  const { name, description } = req.body;
  const id = Number(req.params.id);

  const existing = getOne('SELECT * FROM categories WHERE id = ?', [id]);
  if (!existing) {
    return res.status(404).json({ error: 'Category not found' });
  }

  try {
    runQuery('UPDATE categories SET name = ?, description = ? WHERE id = ?', [
      name || existing.name,
      description !== undefined ? description : existing.description,
      id,
    ]);
    save();
    const category = getOne('SELECT * FROM categories WHERE id = ?', [id]);
    res.json(category);
  } catch (err) {
    if (err.message && err.message.includes('UNIQUE')) {
      return res.status(409).json({ error: `Category "${name}" already exists` });
    }
    res.status(400).json({ error: err.message });
  }
});

// ── DELETE /api/categories/:id — Delete a category ──────────
router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = getOne('SELECT id FROM categories WHERE id = ?', [id]);
  if (!existing) {
    return res.status(404).json({ error: 'Category not found' });
  }
  runQuery('UPDATE products SET category_id = NULL WHERE category_id = ?', [id]);
  runQuery('DELETE FROM categories WHERE id = ?', [id]);
  save();
  res.json({ message: 'Category deleted' });
});

module.exports = router;
