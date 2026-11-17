module.exports = {
  name: 'inventory',
  basePath: '/api/products',
  description: 'Grocery SKUs: stock levels, batches, expiry tracking, FEFO picking and stock movements',
  router: require('./routes'),
  service: require('./service'),
};
