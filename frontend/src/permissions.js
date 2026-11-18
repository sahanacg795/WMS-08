// Mirrors backend/engines/e2-transaction/roles.js so the UI only offers
// actions the logged-in role may perform. The backend still enforces every
// check (403); this only hides buttons that would fail.
const PERMISSIONS = {
  'users.manage': ['ADMIN'],
  'master.write': ['ADMIN', 'MANAGER', 'WAREHOUSE'],
  'batch.write': ['ADMIN', 'MANAGER', 'RECEIVING', 'WAREHOUSE'],
  'ledger.read': ['ADMIN', 'MANAGER', 'RECEIVING', 'WAREHOUSE'],
  'txn.STOCK_IN': ['ADMIN', 'MANAGER', 'RECEIVING', 'WAREHOUSE'],
  'txn.STOCK_OUT': ['ADMIN', 'MANAGER', 'DISPATCH'],
  'txn.ADJUSTMENT': ['ADMIN', 'MANAGER', 'WAREHOUSE'],
  'txn.TRANSFER': ['ADMIN', 'MANAGER', 'WAREHOUSE'],
  'txn.RETURN': ['ADMIN', 'MANAGER', 'RECEIVING', 'ORDER'],
};

export const can = (user, permission) => Boolean(user && (PERMISSIONS[permission] || []).includes(user.role));

export const STOCK_TYPES = ['STOCK_IN', 'STOCK_OUT', 'ADJUSTMENT', 'TRANSFER', 'RETURN'];
export const canMoveStock = (user) => STOCK_TYPES.some((t) => can(user, `txn.${t}`));
