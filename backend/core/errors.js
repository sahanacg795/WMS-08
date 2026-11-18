// Shared error type for all engines. Services throw HttpError; the global
// error handler in server.js turns it into a JSON response.
//   status  - HTTP status code
//   message - human-readable reason
//   details - optional extra JSON (e.g. the original result for a 409 replay)
class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    if (details !== undefined) this.details = details;
  }
}

// Wraps a route handler so thrown errors (sync or async) reach the
// global error handler in server.js.
const wrap = (fn) => (req, res, next) => {
  try {
    const out = fn(req, res, next);
    if (out && typeof out.catch === 'function') out.catch(next);
  } catch (err) {
    next(err);
  }
};

module.exports = { HttpError, wrap };
