// E2 - Access checks used by every engine's routes ("E2 -> all roles:
// authentication tokens and role-permission decisions", Sprint 1 4.12).
const { HttpError } = require('../../core/errors');
const { verifyToken } = require('./auth.service');
const { can } = require('./roles');
const { current } = require('../../core/context');

// 401 when there is no valid token. Sets req.user.
async function requireAuth(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'Login required');
    req.user = await verifyToken(token);
    current().userId = req.user.user_id; // for E4 audit rows of this request
    next();
  } catch (err) {
    next(err);
  }
}

// 403 when the logged-in role lacks the permission.
function requirePermission(permission) {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Login required'));
    if (!can(req.user.role, permission)) {
      return next(new HttpError(403, `Role ${req.user.role} is not allowed to perform this action (${permission})`));
    }
    next();
  };
}

module.exports = { requireAuth, requirePermission };
