const { Router } = require('express');
const { getAll, getOne, runQuery, save } = require('../db/init');
const router = Router();

// ── POST /api/auth/login — Authenticate user ─────────────────
router.post('/login', (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Username/Email and Password are required' });
  }

  // Allow login with either username or email
  const user = getOne(
    'SELECT id, username, email, password, role, full_name FROM users WHERE username = ? OR email = ?',
    [username.trim(), username.trim()]
  );

  if (!user || user.password !== password) {
    return res.status(401).json({ error: 'Invalid username/email or password' });
  }

  // Return user info (strip password)
  res.json({
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    fullName: user.full_name,
  });
});

// ── POST /api/auth/reset — Reset Password, Role, and/or Username ──
router.post('/reset', (req, res) => {
  const { identifier, newUsername, newPassword, newRole } = req.body;

  if (!identifier) {
    return res.status(400).json({ error: 'Current Username or Email is required to identify account' });
  }

  if (!newPassword && !newUsername && !newRole) {
    return res.status(400).json({ error: 'Provide at least one field to update (Password, Username, or Role)' });
  }

  // Find user by username or email
  const user = getOne(
    'SELECT * FROM users WHERE username = ? OR email = ?',
    [identifier.trim(), identifier.trim()]
  );

  if (!user) {
    return res.status(404).json({ error: `Account matching "${identifier}" not found in system` });
  }

  // Check username uniqueness if updating username
  if (newUsername && newUsername.trim() !== user.username) {
    const existing = getOne('SELECT id FROM users WHERE username = ? AND id != ?', [newUsername.trim(), user.id]);
    if (existing) {
      return res.status(409).json({ error: `Username "${newUsername}" is already taken` });
    }
  }

  const updatedUsername = newUsername ? newUsername.trim() : user.username;
  const updatedPassword = newPassword ? newPassword.trim() : user.password;
  const updatedRole = newRole ? newRole.toUpperCase() : user.role;

  try {
    runQuery(
      `UPDATE users SET
         username = ?,
         password = ?,
         role     = ?
       WHERE id = ?`,
      [updatedUsername, updatedPassword, updatedRole, user.id]
    );
    save();

    const updatedUser = getOne(
      'SELECT id, username, email, role, full_name FROM users WHERE id = ?',
      [user.id]
    );

    res.json({
      message: 'Account credentials successfully updated',
      user: {
        id: updatedUser.id,
        username: updatedUser.username,
        email: updatedUser.email,
        role: updatedUser.role,
        fullName: updatedUser.full_name,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to update credentials' });
  }
});

// ── GET /api/auth/users — List roles & demo credentials ────────
router.get('/users', (_req, res) => {
  const users = getAll('SELECT id, username, email, role, full_name, password FROM users ORDER BY id ASC');
  res.json(users);
});

module.exports = router;
