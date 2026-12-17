// Engine registry: each engine exports { id, name, description, routes, init? }.
// server.js mounts every route listed here. Sprint 1 approved engines:
//   E1 Inventory Management, E2 Transaction & Concurrency,
//   E3 Order & Dispatch, E4 Audit, Reporting & Requirements Management
// Mount order = dependency order (Sprint 1 4.10): E1 -> E2 -> E3, E4 alongside.
const engines = [
  require('../engines/e1-inventory'),
  require('../engines/e2-transaction'),
  require('../engines/e3-orders'),
  require('../engines/e4-audit'),
];

function mountEngines(app) {
  for (const engine of engines) {
    for (const [basePath, router] of engine.routes) app.use(basePath, router);
  }
  return engines;
}

async function initEngines() {
  for (const engine of engines) if (engine.init) await engine.init();
}

function describeEngines() {
  return engines.map(({ id, name, description, routes }) => ({ id, name, description, basePaths: routes.map(([p]) => p) }));
}

module.exports = { engines, mountEngines, initEngines, describeEngines };
