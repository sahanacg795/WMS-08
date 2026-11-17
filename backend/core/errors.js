// Shared error type for all engines. Services throw HttpError; the
// engine router (via wrap) turns it into a JSON response.
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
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
