// E4 - Audit, Reporting & Requirements Management Engine (owner: Sahana C Gunjetti)
module.exports = {
  id: 'E4',
  name: 'Audit, Reporting & Requirements Management Engine',
  description: 'Append-only audit trail with correlation IDs, low-stock / expiry / discrepancy alerts, stock movement, order history and bin utilisation reports, requirement traceability',
  routes: [['/api/reports', require('./routes')]],
};
