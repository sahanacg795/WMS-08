// E2 - Authentication (FR7, UC01): bcrypt password hashes + signed JWT tokens.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getAll, getOne, runQuery } = require('../../db/init');
const { HttpError } = require('../../core/errors');
const { ROLES } = require('./roles');
const audit = require('../e4-audit/audit.service');

const TOKEN_TTL = process.env.JWT_EXPIRES_IN || '8h';
let secret = process.env.JWT_SECRET;
if (!secret) {
  secret = crypto.randomBytes(32).toString('hex');
  console.warn('  JWT_SECRET not set in backend/.env - using a random secret (logins reset on restart).');
}

const PUBLIC_FIELDS = 'user_id, username, email, role, full_name, is_active';

function toPublicUser(u) {
  return { id: u.user_id, user_id: u.user_id, username: u.username, email: u.email, role: u.role, fullName: u.full_name };
}

async function login(username, password) {
  if (!username || !password) throw new HttpError(400, 'Username/Email and Password are required');
  const key = String(username).trim();
  const user = await getOne('SELECT * FROM users WHERE username = ? OR email = ?', [key, key]);
  // Same message for unknown user and wrong password (no user enumeration)
  if (!user || !(await bcrypt.compare(String(password), user.password_hash))) {
    await audit.record({ engine: 'E2', entityType: 'USER', entityId: user ? user.user_id : null, action: 'LOGIN_FAILED',
      newValue: { identifier: key.slice(0, 100) }, userId: user ? user.user_id : null });
    throw new HttpError(401, 'Invalid username/email or password');
  }
  if (!user.is_active) throw new HttpError(403, 'Account is disabled');
  await audit.record({ engine: 'E2', entityType: 'USER', entityId: user.user_id, action: 'LOGIN_SUCCESS', newValue: { role: user.role }, userId: user.user_id });
  const token = jwt.sign({ sub: user.user_id, role: user.role, username: user.username }, secret, { expiresIn: TOKEN_TTL });
  return { token, ...toPublicUser(user) };
}

// Verifies a token and re-reads the user, so a disabled account or a role
// change takes effect immediately rather than when the token expires.
async function verifyToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, secret);
  } catch (err) {
    throw new HttpError(401, err.name === 'TokenExpiredError' ? 'Session expired, please log in again' : 'Invalid token');
  }
  const user = await getOne(`SELECT ${PUBLIC_FIELDS} FROM users WHERE user_id = ?`, [payload.sub]);
  if (!user || !user.is_active) throw new HttpError(401, 'Account no longer active');
  return toPublicUser(user);
}

// Admin-only (route enforces users.manage)
async function resetCredentials({ identifier, newUsername, newPassword, newRole }) {
  if (!identifier) throw new HttpError(400, 'Username or email of the account is required');
  if (!newPassword && !newUsername && !newRole) {
    throw new HttpError(400, 'Provide at least one field to update (Password, Username, or Role)');
  }
  if (newRole && !ROLES.includes(String(newRole).toUpperCase())) {
    throw new HttpError(400, `Role must be one of: ${ROLES.join(', ')}`);
  }
  if (newPassword && String(newPassword).trim().length < 6) {
    throw new HttpError(400, 'Password must be at least 6 characters');
  }
  const key = String(identifier).trim();
  const user = await getOne('SELECT * FROM users WHERE username = ? OR email = ?', [key, key]);
  if (!user) throw new HttpError(404, `Account matching "${identifier}" not found`);

  if (newUsername && newUsername.trim() !== user.username) {
    const taken = await getOne('SELECT user_id FROM users WHERE username = ? AND user_id != ?', [newUsername.trim(), user.user_id]);
    if (taken) throw new HttpError(409, `Username "${newUsername}" is already taken`);
  }
  await runQuery('UPDATE users SET username = ?, password_hash = ?, role = ? WHERE user_id = ?', [
    newUsername ? newUsername.trim() : user.username,
    newPassword ? await bcrypt.hash(String(newPassword).trim(), 10) : user.password_hash,
    newRole ? String(newRole).toUpperCase() : user.role,
    user.user_id,
  ]);
  const updated = toPublicUser(await getOne(`SELECT ${PUBLIC_FIELDS} FROM users WHERE user_id = ?`, [user.user_id]));
  await audit.record({ engine: 'E2', entityType: 'USER', entityId: user.user_id, action: 'CREDENTIALS_RESET',
    oldValue: { username: user.username, role: user.role },
    newValue: { username: updated.username, role: updated.role, password_changed: Boolean(newPassword) } });
  return updated;
}

async function listUsers() {
  const rows = await getAll(`SELECT ${PUBLIC_FIELDS}, created_at FROM users ORDER BY user_id`);
  return rows.map((u) => ({ ...toPublicUser(u), is_active: u.is_active, created_at: u.created_at }));
}

module.exports = { login, verifyToken, resetCredentials, listUsers };
