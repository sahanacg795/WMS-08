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
  // FR4 receiving (E1)
  'receiving.write': ['ADMIN', 'MANAGER', 'RECEIVING'],
  // E3 orders: Order staff create, Warehouse pick, Dispatch pack and ship
  'order.create': ['ADMIN', 'MANAGER', 'ORDER'],
  'order.allocate': ['ADMIN', 'MANAGER', 'ORDER', 'WAREHOUSE'],
  'order.pick': ['ADMIN', 'MANAGER', 'WAREHOUSE', 'DISPATCH'],
  'order.pack': ['ADMIN', 'MANAGER', 'DISPATCH'],
  'order.dispatch': ['ADMIN', 'MANAGER', 'DISPATCH'],
  'order.return': ['ADMIN', 'MANAGER', 'ORDER', 'RECEIVING'],
  'order.cancel': ['ADMIN', 'MANAGER', 'ORDER'],
  // E4 reports and audit (Sprint 1 4.20: Manager views all data and reports)
  'reports.read': ['ADMIN', 'MANAGER'],
  'audit.read': ['ADMIN', 'MANAGER'],
};

function can(role, permission) {
  return (PERMISSIONS[permission] || []).includes(role);
}

module.exports = { ROLES, PERMISSIONS, can };
