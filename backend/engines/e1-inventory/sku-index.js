// ====================================================================
// E1 - Hash-map SKU index (Sprint 1 section 4.18)
// In-memory Map: normalised SKU -> product_id, giving O(1) average-case
// lookups for the most frequent query. Built from the database at startup
// and kept in step on every product create / update / delete. The UNIQUE
// B-tree index on products.sku backs it for cold lookups and is the
// source of truth if the map is ever rebuilt.
// ====================================================================
const { getAll } = require('../../db/init');

const normalise = (sku) => String(sku || '').trim().toUpperCase();

class SkuIndex {
  constructor() {
    this.map = new Map();
  }

  async load() {
    const rows = await getAll('SELECT product_id, sku FROM products');
    this.map.clear();
    for (const r of rows) this.map.set(normalise(r.sku), r.product_id);
    return this.map.size;
  }

  get(sku) {
    return this.map.get(normalise(sku));
  }

  set(sku, productId) {
    this.map.set(normalise(sku), productId);
  }

  delete(sku) {
    this.map.delete(normalise(sku));
  }

  get size() {
    return this.map.size;
  }
}

module.exports = { skuIndex: new SkuIndex(), normalise };
