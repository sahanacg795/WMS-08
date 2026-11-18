import React, { useEffect, useState } from 'react';
import API from '../api/axios';

const TYPES = ['', 'STOCK_IN', 'STOCK_OUT', 'ADJUSTMENT', 'TRANSFER_OUT', 'TRANSFER_IN', 'RETURN'];

// E2: the immutable stock ledger. Every stock change is one row here
// (a transfer is two). Rows are never edited or deleted.
export default function Ledger() {
  const [rows, setRows] = useState([]);
  const [type, setType] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    API.get(`/transactions?limit=200${type ? `&type=${type}` : ''}`)
      .then((r) => { setRows(r.data); setError(''); })
      .catch((err) => setError(err.response?.data?.error || 'Could not load the ledger'))
      .finally(() => setLoading(false));
  }, [type]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>Stock Ledger</h2>
          <p style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '2px' }}>
            Append-only record of every stock change (latest 200). Balances are derived from these rows.
          </p>
        </div>
        <select className="filter-chip" value={type} onChange={(e) => setType(e.target.value)}>
          {TYPES.map((t) => <option key={t} value={t}>{t ? t.replace('_', ' ') : 'All transaction types'}</option>)}
        </select>
      </div>

      {error && <div className="form-error-pro">{error}</div>}

      <section className="logistics-table-container">
        <div className="table-scroll">
          <table className="logistics-table">
            <thead>
              <tr>
                <th>#</th><th>Time</th><th>Type</th><th>Product</th><th>Batch</th><th>Bin</th>
                <th style={{ textAlign: 'right' }}>Qty</th><th style={{ textAlign: 'right' }}>Balance after</th>
                <th>Reference</th><th>User</th><th>Idempotency key</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={11} style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>Loading...</td></tr>
              ) : rows.map((r) => (
                <tr key={r.ledger_id}>
                  <td className="font-mono">{r.ledger_id}</td>
                  <td style={{ whiteSpace: 'nowrap', fontSize: '0.76rem' }}>{r.created_at}</td>
                  <td><span className="cat-pill">{r.transaction_type.replace('_', ' ')}</span></td>
                  <td><div className="product-cell-name">{r.product_name}</div><div className="product-cell-desc">{r.sku}</div></td>
                  <td className="font-mono" style={{ fontSize: '0.74rem' }}>{r.batch_number || '-'}</td>
                  <td>{r.location_code}</td>
                  <td style={{ textAlign: 'right' }} className={r.quantity > 0 ? 'qty-pos' : 'qty-neg'}>{r.quantity > 0 ? `+${r.quantity}` : r.quantity} {r.unit}</td>
                  <td style={{ textAlign: 'right' }}>{r.balance_after}</td>
                  <td style={{ fontSize: '0.76rem' }}>{r.reference_type}{r.reference_id ? ` ${r.reference_id}` : ''}{r.reason ? ` · ${r.reason}` : ''}</td>
                  <td>{r.username}</td>
                  <td className="font-mono" style={{ fontSize: '0.68rem', color: '#64748b' }} title={r.idempotency_key}>{r.idempotency_key.slice(0, 14)}{r.idempotency_key.length > 14 ? '...' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
