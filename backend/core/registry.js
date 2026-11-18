// Engine registry: each engine exports { id, name, description, routes, init? }.
// server.js mounts every route listed here. Sprint 1 approved engines:
//   E1 Inventory Management, E2 Transaction & Concurrency (implemented)
//   E3 Order & Dispatch, E4 Audit & Reporting (Sprint 3 - add here when built)
const engines = [
  require('../engines/e1-inventory'),
  require('../engines/e2-transaction'),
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
