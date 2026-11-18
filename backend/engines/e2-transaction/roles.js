// E2 - Role-based access control (Sprint 1 sections 4.11 and 4.20).
// Each protected action names a permission; a permission lists the roles allowed.
const ROLES = ['ADMIN', 'MANAGER', 'RECEIVING', 'WAREHOUSE', 'ORDER', 'DISPATCH'];

const PERMISSIONS = {
  'users.manage': ['ADMIN'],
  'master.write': ['ADMIN', 'MANAGER', 'WAREHOUSE'],            // products, categories, bins
  'batch.write': ['ADMIN', 'MANAGER', 'RECEIVING', 'WAREHOUSE'], // batches are created at goods receipt
  'ledger.read': ['ADMIN', 'MANAGER', 'RECEIVING', 'WAREHOUSE'],
  'txn.STOCK_IN': ['ADMIN', 'MANAGER', 'RECEIVING', 'WAREHOUSE'],
  'txn.STOCK_OUT': ['ADMIN', 'MANAGER', 'DISPATCH'],
  'txn.ADJUSTMENT': ['ADMIN', 'MANAGER', 'WAREHOUSE'],
  'txn.TRANSFER': ['ADMIN', 'MANAGER', 'WAREHOUSE'],
  'txn.RETURN': ['ADMIN', 'MANAGER', 'RECEIVING', 'ORDER'],
};

function can(role, permission) {
  return (PERMISSIONS[permission] || []).includes(role);
}

module.exports = { ROLES, PERMISSIONS, can };
