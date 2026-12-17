// E1 - Inventory Management Engine (owner: Srusti S Koliwad)
const r = require('./routes');
const { skuIndex } = require('./sku-index');

module.exports = {
  id: 'E1',
  name: 'Inventory Management Engine',
  description: 'Products, categories, bins, batches, ledger-derived stock balance, hash-map SKU lookup, availability, FEFO selection, reservations, low-stock/expiry alert rules, and goods receipt (PO, ASN, GRN)',
  routes: [
    ['/api/products', r.productRouter],
    ['/api/categories', r.categoryRouter],
    ['/api/bins', r.binRouter],
    ['/api/batches', r.batchRouter],
    ['/api/stock', r.stockRouter],
    ['/api/suppliers', r.supplierRouter],
    ['/api/purchase-orders', r.poRouter],
    ['/api/asns', r.asnRouter],
  ],
  async init() {
    const n = await skuIndex.load();
    console.log(`  E1 SKU hash index loaded: ${n} SKUs`);
    // Bring alerts in line with the current stock (e.g. after a fresh seed)
    const { runWithContext } = require('../../core/context');
    const alerts = require('./alerts');
    await runWithContext({}, async () => { await alerts.scanAllStock(); await alerts.scanExpiry(); });
  },
};
