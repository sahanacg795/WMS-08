// Engine registry: every engine exports { name, basePath, description, router, service }.
// server.js mounts whatever is listed here, so adding an engine (e.g. the
// Phase 2 Orders engine) is one require + one array entry.
const engines = [
  require('../engines/auth'),
  require('../engines/catalog'),
  require('../engines/inventory'),
];

function mountEngines(app) {
  for (const engine of engines) {
    app.use(engine.basePath, engine.router);
  }
  return engines;
}

function describeEngines() {
  return engines.map(({ name, basePath, description }) => ({ name, basePath, description }));
}

module.exports = { engines, mountEngines, describeEngines };
