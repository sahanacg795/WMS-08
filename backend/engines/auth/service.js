const { getAll, getOne, runQuery, save } = require('../../db/init');
const { HttpError } = require('../../core/errors');

const PUBLIC_FIELDS = 'id, username, email, role, full_name';

function toPublicUser(u) {
  return { id: u.id, username: u.username, email: u.email, role: u.role, fullName: u.full_name };
}

function findByIdentifier(identifier) {
  const key = identifier.trim();
  return getOne('SELECT * FROM users WHERE username = ? OR email = ?', [key, key]);
}

function login(username, password) {
  if (!username || !password) {
    throw new HttpError(400, 'Username/Email and Password are required');
  }
  const user = findByIdentifier(username);
  if (!user || user.password !== password) {
    throw new HttpError(401, 'Invalid username/email or password');
  }
  return toPublicUser(user);
}

function resetCredentials({ identifier, newUsername, newPassword, newRole }) {
  if (!identifier) {
    throw new HttpError(400, 'Current Username or Email is required to identify account');
  }
  if (!newPassword && !newUsername && !newRole) {
    throw new HttpError(400, 'Provide at least one field to update (Password, Username, or Role)');
  }

  const user = findByIdentifier(identifier);
  if (!user) {
    throw new HttpError(404, `Account matching "${identifier}" not found in system`);
  }

  if (newUsername && newUsername.trim() !== user.username) {
    const taken = getOne('SELECT id FROM users WHERE username = ? AND id != ?', [newUsername.trim(), user.id]);
    if (taken) throw new HttpError(409, `Username "${newUsername}" is already taken`);
  }

  runQuery('UPDATE users SET username = ?, password = ?, role = ? WHERE id = ?', [
    newUsername ? newUsername.trim() : user.username,
    newPassword ? newPassword.trim() : user.password,
    newRole ? newRole.toUpperCase() : user.role,
    user.id,
  ]);
  save();

  const updated = getOne(`SELECT ${PUBLIC_FIELDS} FROM users WHERE id = ?`, [user.id]);
  return toPublicUser(updated);
}

function listUsers() {
  // Kept identical to the Phase 1 API (includes demo passwords for the quick-login cards).
  return getAll(`SELECT ${PUBLIC_FIELDS}, password FROM users ORDER BY id ASC`);
}

module.exports = { login, resetCredentials, listUsers };
