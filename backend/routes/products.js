const { Router } = require('express');
const { getAll, getOne, insertAndGetId, runQuery, save } = require('../db/init');
const router = Router();

// ── GET /api/products — List all (with optional search & category filter) ──
router.get('/', (req, res) => {
  const { search, category_id } = req.query;

  let sql = `
    SELECT p.*, c.name AS category_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    WHERE 1=1
  `;
  const params = [];

  if (search) {
    sql += ' AND (p.name LIKE ? OR p.sku LIKE ?)';
    params.push(`%${search}%`, `%${search}%`);
  }
  if (category_id) {
    sql += ' AND p.category_id = ?';
    params.push(Number(category_id));
  }

  sql += ' ORDER BY p.updated_at DESC';
  const products = getAll(sql, params);
  res.json(products);
});

// ── GET /api/products/stats — Summary statistics ────────────
router.get('/stats', (_req, res) => {
  const total     = getOne('SELECT COUNT(*) AS count FROM products');
  const inStock   = getOne('SELECT COUNT(*) AS count FROM products WHERE quantity > min_stock_level');
  const lowStock  = getOne('SELECT COUNT(*) AS count FROM products WHERE quantity > 0 AND quantity <= min_stock_level');
  const outStock  = getOne('SELECT COUNT(*) AS count FROM products WHERE quantity = 0');
  const totalVal  = getOne('SELECT COALESCE(SUM(price * quantity), 0) AS value FROM products');

  // Category breakdown for dashboard charts
  const categoryBreakdown = getAll(`
    SELECT c.id, c.name, COUNT(p.id) AS count, COALESCE(SUM(p.price * p.quantity), 0) AS valuation
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id
    ORDER BY valuation DESC
  `);

  // Low stock alert items
  const lowStockList = getAll(`
    SELECT p.*, c.name AS category_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    WHERE p.quantity <= p.min_stock_level
    ORDER BY p.quantity ASC
    LIMIT 6
  `);

  // Recent inventory updates
  const recentItems = getAll(`
    SELECT p.*, c.name AS category_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    ORDER BY p.updated_at DESC
    LIMIT 6
  `);

  res.json({
    totalProducts: total?.count || 0,
    inStock:       inStock?.count || 0,
    lowStock:      lowStock?.count || 0,
    outOfStock:    outStock?.count || 0,
    totalInventoryValue: totalVal?.value || 0,
    categoryBreakdown,
    lowStockList,
    recentItems,
  });
});

// ── GET /api/products/:id — Get single product ──────────────
router.get('/:id', (req, res) => {
  const product = getOne(`
    SELECT p.*, c.name AS category_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    WHERE p.id = ?
  `, [Number(req.params.id)]);

  if (!product) {
    return res.status(404).json({ error: 'Product not found' });
  }
  res.json(product);
});

// ── POST /api/products — Create a new product ───────────────
router.post('/', (req, res) => {
  const { sku, name, description, price, quantity, min_stock_level, location, category_id } = req.body;

  if (!sku || !name) {
    return res.status(400).json({ error: 'SKU and Name are required' });
  }

  const existing = getOne('SELECT id FROM products WHERE sku = ?', [sku]);
  if (existing) {
    return res.status(409).json({ error: `SKU "${sku}" already exists` });
  }

  try {
    const id = insertAndGetId(
      `INSERT INTO products (sku, name, description, price, quantity, min_stock_level, location, category_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [sku, name, description || null, price || 0, quantity || 0, min_stock_level || 10, location || null, category_id || null]
    );
    save();

    const product = getOne(`
      SELECT p.*, c.name AS category_name
      FROM products p LEFT JOIN categories c ON p.category_id = c.id
      WHERE p.id = ?
    `, [id]);

    res.status(201).json(product);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── PUT /api/products/:id — Update a product ────────────────
router.put('/:id', (req, res) => {
  const { sku, name, description, price, quantity, min_stock_level, location, category_id } = req.body;
  const id = Number(req.params.id);

  const existing = getOne('SELECT * FROM products WHERE id = ?', [id]);
  if (!existing) {
    return res.status(404).json({ error: 'Product not found' });
  }

  if (sku) {
    const dup = getOne('SELECT id FROM products WHERE sku = ? AND id != ?', [sku, id]);
    if (dup) {
      return res.status(409).json({ error: `SKU "${sku}" already exists` });
    }
  }

  try {
    runQuery(`
      UPDATE products SET
        sku             = ?,
        name            = ?,
        description     = ?,
        price           = ?,
        quantity        = ?,
        min_stock_level = ?,
        location        = ?,
        category_id     = ?,
        updated_at      = datetime('now')
      WHERE id = ?
    `, [
      sku || existing.sku,
      name || existing.name,
      description !== undefined ? description : existing.description,
      price !== undefined ? price : existing.price,
      quantity !== undefined ? quantity : existing.quantity,
      min_stock_level !== undefined ? min_stock_level : existing.min_stock_level,
      location !== undefined ? location : existing.location,
      category_id !== undefined ? category_id : existing.category_id,
      id,
    ]);
    save();

    const product = getOne(`
      SELECT p.*, c.name AS category_name
      FROM products p LEFT JOIN categories c ON p.category_id = c.id
      WHERE p.id = ?
    `, [id]);

    res.json(product);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── DELETE /api/products/:id — Delete a product ─────────────
router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = getOne('SELECT id FROM products WHERE id = ?', [id]);
  if (!existing) {
    return res.status(404).json({ error: 'Product not found' });
  }
  runQuery('DELETE FROM products WHERE id = ?', [id]);
  save();
  res.json({ message: 'Product deleted' });
});

module.exports = router;
