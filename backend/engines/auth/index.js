module.exports = {
  name: 'auth',
  basePath: '/api/auth',
  description: 'Operator authentication, credential reset and user listing',
  router: require('./routes'),
  service: require('./service'),
};
