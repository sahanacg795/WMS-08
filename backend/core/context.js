// Request context shared by every engine during one API call.
// server.js opens a context per request; E2 requireAuth fills in the user.
// E4 audit.record() reads it, so every audit row written while serving the
// request carries the same correlation_id - the thread that ties one user
// action together across E1, E2, E3 and E4.
const { AsyncLocalStorage } = require('async_hooks');
const crypto = require('crypto');

const storage = new AsyncLocalStorage();
const ID_RE = /^[A-Za-z0-9._:-]{8,64}$/;

// Express middleware: accept a well-formed X-Correlation-Id from the client
// or create one, and echo it on the response.
function contextMiddleware(req, res, next) {
  const incoming = req.headers['x-correlation-id'];
  const correlationId = typeof incoming === 'string' && ID_RE.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('X-Correlation-Id', correlationId);
  storage.run({ correlationId, userId: null }, next);
}

const current = () => storage.getStore() || { correlationId: null, userId: null };

// For background work (startup alert scan) outside any request
const runWithContext = (ctx, fn) => storage.run({ correlationId: null, userId: null, ...ctx }, fn);

module.exports = { contextMiddleware, current, runWithContext };
