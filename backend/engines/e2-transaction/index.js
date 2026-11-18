// E2 - Transaction & Concurrency Management Engine (owner: Kanchana H)
module.exports = {
  id: 'E2',
  name: 'Transaction & Concurrency Management Engine',
  description: 'Authentication, role-based access, and the only path that changes stock (ledger + balance in one locked transaction, idempotency keys)',
  routes: [
    ['/api/auth', require('./auth.routes')],
    ['/api/transactions', require('./transactions.routes')],
  ],
};
