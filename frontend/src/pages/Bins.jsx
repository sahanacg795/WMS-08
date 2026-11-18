import React, { useCallback, useEffect, useState } from 'react';
import API from '../api/axios';
import { can } from '../permissions';
import { PlusIcon } from '../components/Icons';

const STORAGE = { AMBIENT: 'Ambient', CHILLED: 'Chilled', FROZEN: 'Frozen' };

// E1: bins (location, zone, capacity) and batches (expiry, FEFO). Bin fill is
// maintained by E2 together with the ledger and is read-only here.
export default function Bins({ currentUser }) {
  const [bins, setBins] = useState([]);
  const [batches, setBatches] = useState([]);
  const [storage, setStorage] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ location_code: '', zone_name: '', storage_type: 'AMBIENT', capacity: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const canEdit = can(currentUser, 'master.write');

  const load = useCallback(async () => {
    const q = storage ? `?storage_type=${storage}` : '';
    const [b, bt] = await Promise.all([API.get(`/bins${q}`), API.get('/batches')]);
    setBins(b.data);
    setBatches(storage ? bt.data.filter((x) => b.data.some((bin) => bin.bin_id === x.bin_id)) : bt.data);
    setLoading(false);
  }, [storage]);

  useEffect(() => { load().catch(() => setLoading(false)); }, [load]);

  const addBin = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await API.post('/bins', { ...form, capacity: parseInt(form.capacity, 10) });
      setAdding(false);
      setForm({ location_code: '', zone_name: '', storage_type: 'AMBIENT', capacity: '' });
      load();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not add bin');
    }
  };

  if (loading) return <div style={{ padding: '60px', textAlign: 'center', color: '#64748b' }}>Loading bins...</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>Bins & Batches</h2>
          <p style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '2px' }}>
            {bins.length} bins · fill is updated only by stock transactions in the same database transaction as the ledger
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <select className="filter-chip" value={storage} onChange={(e) => setStorage(e.target.value)}>
            <option value="">All storage types</option>
            {Object.entries(STORAGE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {canEdit && (
            <button className="btn-action primary" onClick={() => setAdding(true)}>
              <PlusIcon size={15} color="#ffffff" /><span>Add Bin</span>
            </button>
          )}
        </div>
      </div>

      <section className="logistics-table-container">
        <div className="table-scroll">
          <table className="logistics-table">
            <thead>
              <tr><th>Bin</th><th>Zone</th><th>Storage</th><th style={{ textAlign: 'right' }}>Fill / Capacity</th><th>Utilisation</th><th style={{ textAlign: 'right' }}>Products</th></tr>
            </thead>
            <tbody>
              {bins.map((b) => {
                const pct = Number(b.utilisation_pct);
                return (
                  <tr key={b.bin_id}>
                    <td><span className="sku-badge">{b.location_code}</span></td>
                    <td>{b.zone_name}</td>
                    <td><span className="cat-pill">{STORAGE[b.storage_type]}</span></td>
                    <td style={{ textAlign: 'right' }} className="font-mono">{b.current_fill} / {b.capacity}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div className="util-bar"><span className={pct >= 90 ? 'red' : pct >= 70 ? 'amber' : ''} style={{ width: `${Math.min(100, pct)}%` }} /></div>
                        <span style={{ fontSize: '0.72rem', color: '#64748b' }}>{pct}%</span>
                      </div>
                    </td>
                    <td style={{ textAlign: 'right' }}>{b.product_count}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div>
        <h3 style={{ fontSize: '1rem', fontWeight: 800, color: '#0f172a', marginBottom: '10px' }}>Batches with stock (FEFO order)</h3>
        <section className="logistics-table-container">
          <div className="table-scroll">
            <table className="logistics-table">
              <thead>
                <tr><th>Batch</th><th>Product</th><th>Put-away bin</th><th style={{ textAlign: 'right' }}>Quantity</th><th>Manufactured</th><th>Expiry</th><th>Status</th></tr>
              </thead>
              <tbody>
                {batches.map((b) => {
                  const expired = Boolean(b.is_expired);
                  const soon = !expired && b.days_to_expiry !== null && b.days_to_expiry <= 7;
                  return (
                    <tr key={b.batch_id} className={expired ? 'row-out-stock' : soon ? 'row-low-stock' : ''}>
                      <td><span className="font-mono" style={{ fontSize: '0.76rem', fontWeight: 700 }}>{b.batch_number}</span></td>
                      <td><div className="product-cell-name">{b.product_name}</div><div className="product-cell-desc">{b.sku}</div></td>
                      <td>{b.location_code}</td>
                      <td style={{ textAlign: 'right' }}>{b.quantity} {b.unit}</td>
                      <td>{b.manufacture_date || '-'}</td>
                      <td>{b.expiry_date || 'No expiry'}</td>
                      <td>
                        <span className={`status-pill ${expired ? 'red' : soon ? 'amber' : 'green'}`}>
                          <span className="dot" />
                          <span>{expired ? 'Expired' : soon ? `${b.days_to_expiry}d left` : 'OK'}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {adding && (
        <div className="modal-overlay" onClick={() => setAdding(false)}>
          <div className="modal-content modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-pro"><div><h3>Add Bin</h3><p>New storage location in the warehouse</p></div></div>
            <form onSubmit={addBin}>
              <div className="modal-body-pro">
                {error && <div className="form-error-pro">{error}</div>}
                <div className="form-grid-2">
                  <div className="form-group-pro"><label>Location code *</label>
                    <input className="font-mono" value={form.location_code} onChange={(e) => setForm({ ...form, location_code: e.target.value })} placeholder="e.g. COLD-R9" autoFocus /></div>
                  <div className="form-group-pro"><label>Capacity (units) *</label>
                    <input type="number" min="1" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} /></div>
                </div>
                <div className="form-group-pro"><label>Zone name *</label>
                  <input value={form.zone_name} onChange={(e) => setForm({ ...form, zone_name: e.target.value })} placeholder="e.g. Cold Room - Rack 9" /></div>
                <div className="form-group-pro"><label>Storage type</label>
                  <select value={form.storage_type} onChange={(e) => setForm({ ...form, storage_type: e.target.value })}>
                    {Object.entries(STORAGE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select></div>
              </div>
              <div className="modal-footer-pro">
                <button type="button" className="btn-action outline" onClick={() => setAdding(false)}>Cancel</button>
                <button type="submit" className="btn-action primary">Add Bin</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
