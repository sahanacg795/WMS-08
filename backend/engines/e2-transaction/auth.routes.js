const { Router } = require('express');
const { wrap } = require('../../core/errors');
const auth = require('./auth.service');
const { requireAuth, requirePermission } = require('./middleware');

const router = Router();

// Public
router.post('/login', wrap(async (req, res) => {
  res.json(await auth.login(req.body.username, req.body.password));
}));

// Logged-in user
router.get('/me', requireAuth, wrap(async (req, res) => res.json(req.user)));

// Admin only
router.post('/reset', requireAuth, requirePermission('users.manage'), wrap(async (req, res) => {
  const user = await auth.resetCredentials(req.body);
  res.json({ message: 'Account credentials successfully updated', user });
}));
router.get('/users', requireAuth, requirePermission('users.manage'), wrap(async (_req, res) => {
  res.json(await auth.listUsers());
}));

module.exports = router;
