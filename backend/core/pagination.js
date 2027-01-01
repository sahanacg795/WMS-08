// Shared limit / offset paging for list endpoints.
//   ?limit=50&offset=100  -> rows 101-150; X-Total-Count = all matching rows
// Lists that returned everything before still do when neither is given, so
// existing clients keep working. A limit above `max` is reduced to `max`.
const { HttpError } = require('./errors');

const given = (v) => v !== undefined && v !== '';

function wholeNumber(value, name, min) {
  const n = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(n) || n < min) {
    throw new HttpError(400, `${name} must be a whole number of ${min} or more`);
  }
  return n;
}

// Returns { limit, offset }, or null when the caller did not ask for a page
// and the endpoint is not one that always pages (`always`).
function parsePage({ limit, offset } = {}, { max = 500, fallback = 100, always = false } = {}) {
  if (!always && !given(limit) && !given(offset)) return null;
  return {
    limit: given(limit) ? Math.min(wholeNumber(limit, 'limit', 1), max) : fallback,
    offset: given(offset) ? wholeNumber(offset, 'offset', 0) : 0,
  };
}

// Sends the rows as a plain array and the full count in a header
function sendPage(res, { rows, total }) {
  res.set('X-Total-Count', String(total));
  res.json(rows);
}

module.exports = { parsePage, sendPage };
