const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
const { initDatabase, closeDatabase, config: dbConfig } = require('./db/init');
const { mountEngines, initEngines, describeEngines } = require('./core/registry');
const { contextMiddleware, current } = require('./core/context');
const { stats: dbStats } = require('./db/init');

const app = express();
const PORT = process.env.PORT || 4000;

// Middleware
app.use(cors({ origin: true, credentials: true, exposedHeaders: ['X-Correlation-Id', 'X-Total-Count'] }));
app.use(contextMiddleware); // correlation ID per request (E4 audit)
app.use(express.json({ limit: '100kb' }));

// Engines (E1 Inventory, E2 Transaction, E3 Orders, E4 Audit)
mountEngines(app);

// System endpoints
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), engines: describeEngines().map((e) => `${e.id} ${e.name}`), db: dbStats() });
});

app.get('/api/engines', (_req, res) => {
  res.json(describeEngines());
});

// Error handler
// Unknown /api routes -> JSON 404
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Malformed JSON body -> 400; HttpError -> its status; anything else -> 500
// without leaking internals (stack traces and SQL stay in the server log).
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body' });
  const correlation_id = current().correlationId;
  if (err.status === 503) {
    // Retries exhausted / pool full: retryable, so say when to come back
    res.set('Retry-After', String((err.details && err.details.retry_after_seconds) || 1));
    return res.status(503).json({ error: err.message, correlation_id, ...(err.details || {}) });
  }
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message, correlation_id, ...(err.details || {}) });
  }
  console.error('[ERROR]', correlation_id, err.code || '', err.sqlMessage || err.message);
  res.status(500).json({ error: 'Internal server error', correlation_id });
});

// Start (connects to MySQL first)
async function start() {
  await initDatabase();
  await initEngines();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n  WMS API running at  http://localhost:${PORT}`);
    for (const e of describeEngines()) console.log(`  ${e.id} ${e.name}: ${e.basePaths.join(', ')}`);
    console.log('');
  });
}

// Readable hints for the usual MySQL setup mistakes
const DB_HINTS = {
  ECONNREFUSED: `MySQL is not running on ${dbConfig.host}:${dbConfig.port}. Start it (macOS: brew services start mysql).`,
  ER_ACCESS_DENIED_ERROR: `MySQL rejected user "${dbConfig.user}". Check DB_USER / DB_PASSWORD in backend/.env.`,
  ENOTFOUND: `Unknown MySQL host "${dbConfig.host}". Check DB_HOST in backend/.env.`,
  OLD_SCHEMA: 'Rebuild the database: npm run db:reset --prefix backend',
};

if (require.main === module) {
  start().catch(onStartError);
  process.on('SIGINT', async () => {
    await closeDatabase();
    process.exit(0);
  });
}

function onStartError(err) {
  console.error('\n  Failed to start WMS API:', err.code || '', err.sqlMessage || err.message);
  if (DB_HINTS[err.code]) console.error(`  Hint: ${DB_HINTS[err.code]}`);
  console.error('  (Database settings: backend/.env - copy backend/.env.example if it is missing)\n');
  process.exit(1);
}

// Exported for the automated tests (tests/*.test.js)
module.exports = { app };
