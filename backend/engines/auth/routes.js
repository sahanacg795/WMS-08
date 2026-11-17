const { Router } = require('express');
const { wrap } = require('../../core/errors');
const auth = require('./service');

const router = Router();

router.post('/login', wrap((req, res) => {
  res.json(auth.login(req.body.username, req.body.password));
}));

router.post('/reset', wrap((req, res) => {
  const user = auth.resetCredentials(req.body);
  res.json({ message: 'Account credentials successfully updated', user });
}));

router.get('/users', wrap((_req, res) => {
  res.json(auth.listUsers());
}));

module.exports = router;
