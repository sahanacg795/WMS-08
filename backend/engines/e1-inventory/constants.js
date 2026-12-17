// E1 shared constants and validators
const UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'pack', 'pouch', 'bag', 'box', 'tray', 'tin', 'jar', 'cup', 'dozen'];
const STORAGE_TYPES = ['AMBIENT', 'CHILLED', 'FROZEN'];
// Days ahead that count as "expiring soon"
const EXPIRY_ALERT_DAYS = Math.max(1, Math.floor(Number(process.env.EXPIRY_ALERT_DAYS))) || 7;

const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isPositiveInt = (v) => Number.isInteger(Number(v)) && Number(v) > 0 && v !== '' && v !== null;

// FEFO order: earliest expiry first, non-expiring last; ties FIFO by
// manufacture date, then batch id (Sprint 1 4.18). Used on v_batch_stock as v.
const FEFO_ORDER = 'v.expiry_date IS NULL, v.expiry_date ASC, v.manufacture_date IS NULL, v.manufacture_date ASC, v.batch_id ASC';

module.exports = { UNITS, STORAGE_TYPES, EXPIRY_ALERT_DAYS, FEFO_ORDER, isDate, isPositiveInt };
