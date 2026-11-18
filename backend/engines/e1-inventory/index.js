// E1 - Inventory Management Engine (owner: Srusti S Koliwad)
const r = require('./routes');
const { skuIndex } = require('./sku-index');

module.exports = {
  id: 'E1',
  name: 'Inventory Management Engine',
  description: 'Products, categories, bins, batches, ledger-derived stock balance, hash-map SKU lookup, availability and FEFO selection',
  routes: [
    ['/api/products', r.productRouter],
    ['/api/categories', r.categoryRouter],
    ['/api/bins', r.binRouter],
    ['/api/batches', r.batchRouter],
    ['/api/stock', r.stockRouter],
  ],
  async init() {
    const n = await skuIndex.load();
    console.log(`  E1 SKU hash index loaded: ${n} SKUs`);
  },
};
