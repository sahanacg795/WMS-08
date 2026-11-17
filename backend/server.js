const express = require('express');
const cors = require('cors');
const { initDatabase } = require('./db/init');
const { mountEngines, describeEngines } = require('./core/registry');

const app = express();
const PORT = process.env.PORT || 4000;

// ── Middleware ────────────────────────────────────────────────
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

// ── Engines (auth, catalog, inventory) ───────────────────────
mountEngines(app);

// ── System endpoints ─────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), engines: describeEngines().map((e) => e.name) });
});

app.get('/api/engines', (_req, res) => {
  res.json(describeEngines());
});

// ── Error handler ────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  if (!err.status || err.status >= 500) console.error('[ERROR]', err.message);
  res.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
});

// ── Start (async because sql.js init is async) ──────────────
async function start() {
  await initDatabase();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n  WMS API running at  http://localhost:${PORT}`);
    console.log(`  Engines: ${describeEngines().map((e) => `${e.name} (${e.basePath})`).join(', ')}`);
    console.log('  Database stored at  ./data/warehouse.db\n');
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
