module.exports = {
  name: 'catalog',
  basePath: '/api/categories',
  description: 'Commodity categories (Hubballi commercial sectors)',
  router: require('./routes'),
  service: require('./service'),
};
