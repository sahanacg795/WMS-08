import React, { useCallback, useEffect, useState } from 'react';
import API from '../api/axios';
import { can } from '../permissions';
import { PlusIcon } from '../components/Icons';

// FR4 inbound receiving (E1): Purchase Order -> ASN -> arrival -> GRN.
// The GRN creates the batch and posts STOCK_IN through E2 in one transaction;
// rejected units raise an E4 discrepancy alert.
const PO_COLOR = { DRAFT: 'amber', SENT: 'amber', PARTIALLY_RECEIVED: 'amber', RECEIVED: 'green', CLOSED: 'green' };
const errText = (err, fallback) => {
  const d = err.response?.data;
  return d ? `${d.error}${d.correlation_id ? ` (ref ${d.correlation_id.slice(0, 8)})` : ''}` : fallback;
};
const today = () => new Date().toISOString().slice(0, 10);

export default function Receiving({ currentUser }) {
  const [pos, setPos] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [bins, setBins] = useState([]);
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ supplier_id: '', notes: '', lines: [{ product_id: '', ordered_qty: '' }] });
  const [grnFor, setGrnFor] = useState(null);
  const [grnLines, setGrnLines] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const canWrite = can(currentUser, 'receiving.write');

  const load = useCallback(async () => setPos((await API.get('/purchase-orders')).data), []);
  useEffect(() => {
    load().catch((e) => setError(errText(e, 'Could not load purchase orders')));
    Promise.all([API.get('/suppliers'), API.get('/products'), API.get('/bins')])
      .then(([s, p, b]) => { setSuppliers(s.data); setProducts(p.data); setBins(b.data); }).catch(() => {});
  }, [load]);

  const open = async (id) => {
    try { setSelected((await API.get(`/purchase-orders/${id}`)).data); } catch (e) { setError(errText(e, 'Could not load PO')); }
  };
  const act = async (label, fn) => {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); setNotice(label); await load(); if (selected) await open(selected.po_id); } catch (e) { setError(errText(e, `${label} failed`)); }
    setBusy(false);
  };

  const createPO = async (e) => {
    e.preventDefault();
    const lines = form.lines.filter((l) => l.product_id && l.ordered_qty).map((l) => ({ product_id: Number(l.product_id), ordered_qty: Number(l.ordered_qty) }));
    setBusy(true); setError('');
    try {
      const r = await API.post('/purchase-orders', { supplier_id: Number(form.supplier_id), notes: form.notes || undefined, lines });
      setCreating(false); setForm({ supplier_id: '', notes: '', lines: [{ product_id: '', ordered_qty: '' }] });
      setNotice(`PO ${r.data.po_id} created`); await load(); await open(r.data.po_id);
    } catch (err) { setError(errText(err, 'Could not create PO')); }
    setBusy(false);
  };

  const startGRN = (asn) => {
    setGrnFor(asn);
    setGrnLines(selected.lines.filter((l) => l.received_qty + l.rejected_qty < l.ordered_qty).map((l) => ({
      po_line_id: l.line_id, sku: l.sku, storage_type: l.storage_type, perishable: l.is_perishable,
      remaining: l.ordered_qty - l.received_qty - l.rejected_qty,
      accepted_qty: String(l.ordered_qty - l.received_qty - l.rejected_qty), rejected_qty: '0',
      batch_number: `B-${l.sku}-${today().replace(/-/g, '')}`, bin_id: '', expiry_date: '',
    })));
  };

  const submitGRN = async (e) => {
    e.preventDefault();
    const lines = grnLines.filter((l) => Number(l.accepted_qty) + Number(l.rejected_qty) > 0).map((l) => ({
      po_line_id: l.po_line_id, accepted_qty: Number(l.accepted_qty), rejected_qty: Number(l.rejected_qty),
      ...(Number(l.accepted_qty) > 0 ? { batch_number: l.batch_number, bin_id: Number(l.bin_id), expiry_date: l.expiry_date || undefined } : {}),
    }));
    await act('Goods received; stock posted to the ledger', async () => { await API.post(`/asns/${grnFor.asn_id}/grn`, { lines }); setGrnFor(null); });
  };

  const setLine = (i, k, v) => { const ls = [...grnLines]; ls[i] = { ...ls[i], [k]: v }; setGrnLines(ls); };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>Inbound Receiving</h2>
          <p style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '2px' }}>Purchase order → ASN → arrival → goods receipt note (GRN) with inspection</p>
        </div>
        {canWrite && <button className="btn-action primary" onClick={() => setCreating(true)}><PlusIcon size={15} color="#ffffff" /><span>New Purchase Order</span></button>}
      </div>

      {error && <div className="form-error-pro">{error}</div>}
      {notice && <div style={{ padding: '10px 14px', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '8px', color: '#047857', fontSize: '0.8rem', fontWeight: 600 }}>{notice}</div>}

      <section className="logistics-table-container">
        <div className="table-scroll">
          <table className="logistics-table">
            <thead><tr><th>PO</th><th>Supplier</th><th>Status</th><th style={{ textAlign: 'right' }}>Lines</th><th>Created</th></tr></thead>
            <tbody>
              {!pos.length && <tr><td colSpan={5} style={{ textAlign: 'center', padding: '30px', color: '#64748b' }}>No purchase orders yet</td></tr>}
              {pos.map((p) => (
                <tr key={p.po_id} onClick={() => open(p.po_id)} style={{ cursor: 'pointer', background: selected?.po_id === p.po_id ? '#eff6ff' : undefined }}>
                  <td className="font-mono">PO-{p.po_id}</td><td>{p.supplier_name}</td>
                  <td><span className={`status-pill ${PO_COLOR[p.status]}`}><span className="dot" /><span>{p.status.replace('_', ' ')}</span></span></td>
                  <td style={{ textAlign: 'right' }}>{p.line_count ?? '-'}</td>
                  <td style={{ fontSize: '0.76rem' }}>{String(p.created_at).slice(0, 19).replace('T', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {selected && (
        <section className="logistics-table-container" style={{ padding: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
            <div>
              <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>PO-{selected.po_id} · {selected.supplier_name}</h3>
              <p style={{ fontSize: '0.76rem', color: '#64748b' }}>Status {selected.status} · created by {selected.created_by_name}</p>
            </div>
            {canWrite && (
              <div style={{ display: 'flex', gap: '8px' }}>
                {selected.status === 'DRAFT' && <button className="btn-action primary" disabled={busy} onClick={() => act('PO sent to supplier', () => API.post(`/purchase-orders/${selected.po_id}/send`))}>Send to supplier</button>}
                {['SENT', 'PARTIALLY_RECEIVED'].includes(selected.status) && <button className="btn-action outline" disabled={busy} onClick={() => act('ASN recorded', () => API.post(`/purchase-orders/${selected.po_id}/asn`, { expected_date: today() }))}>Record ASN (today)</button>}
                {['PARTIALLY_RECEIVED', 'RECEIVED'].includes(selected.status) && <button className="btn-action outline" disabled={busy} onClick={() => act('PO closed', () => API.post(`/purchase-orders/${selected.po_id}/close`))}>Close PO</button>}
              </div>
            )}
          </div>
          <table className="logistics-table">
            <thead><tr><th>Line</th><th>Product</th><th style={{ textAlign: 'right' }}>Ordered</th><th style={{ textAlign: 'right' }}>Received</th><th style={{ textAlign: 'right' }}>Rejected</th></tr></thead>
            <tbody>{selected.lines.map((l) => (
              <tr key={l.line_id}><td className="font-mono">{l.line_id}</td><td><div className="product-cell-name">{l.product_name}</div><div className="product-cell-desc">{l.sku}</div></td>
                <td style={{ textAlign: 'right' }}>{l.ordered_qty} {l.unit}</td><td style={{ textAlign: 'right' }}>{l.received_qty}</td><td style={{ textAlign: 'right' }}>{l.rejected_qty}</td></tr>
            ))}</tbody>
          </table>
          {selected.asns.length > 0 && (
            <>
              <h4 style={{ fontSize: '0.86rem', fontWeight: 800, margin: '14px 0 6px' }}>Advance shipping notices</h4>
              <table className="logistics-table">
                <thead><tr><th>ASN</th><th>Expected</th><th>Arrived</th><th>Status</th><th /></tr></thead>
                <tbody>{selected.asns.map((a) => (
                  <tr key={a.asn_id}><td className="font-mono">ASN-{a.asn_id}</td><td>{String(a.expected_date).slice(0, 10)}</td><td>{a.actual_date ? String(a.actual_date).slice(0, 10) : '-'}</td>
                    <td><span className="cat-pill">{a.status}</span></td>
                    <td>{canWrite && a.status === 'EXPECTED' && <button className="btn-action outline" disabled={busy} onClick={() => act('Truck arrival recorded', () => API.post(`/asns/${a.asn_id}/arrive`, { actual_date: today() }))}>Mark arrived</button>}
                      {canWrite && a.status === 'ARRIVED' && <button className="btn-action primary" disabled={busy} onClick={() => startGRN(a)}>Inspect & receive (GRN)</button>}</td></tr>
                ))}</tbody>
              </table>
            </>
          )}
          {selected.grns.length > 0 && <p style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '10px' }}>GRNs: {selected.grns.map((g) => `GRN-${g.grn_id} by ${g.inspected_by_name}`).join(', ')}</p>}
        </section>
      )}

      {creating && (
        <div className="modal-overlay" onClick={() => setCreating(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-pro"><div><h3>New Purchase Order</h3><p>Starts as DRAFT; send it to record ASNs</p></div></div>
            <form onSubmit={createPO}>
              <div className="modal-body-pro">
                {error && <div className="form-error-pro">{error}</div>}
                <div className="form-group-pro"><label>Supplier *</label>
                  <select value={form.supplier_id} onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}>
                    <option value="">Select supplier</option>{suppliers.map((s) => <option key={s.supplier_id} value={s.supplier_id}>{s.name}</option>)}
                  </select></div>
                {form.lines.map((l, i) => (
                  <div className="form-grid-2" key={i}>
                    <div className="form-group-pro"><label>Product</label>
                      <select value={l.product_id} onChange={(e) => { const lines = [...form.lines]; lines[i] = { ...l, product_id: e.target.value }; setForm({ ...form, lines }); }}>
                        <option value="">Select product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}
                      </select></div>
                    <div className="form-group-pro"><label>Ordered quantity</label>
                      <input type="number" min="1" value={l.ordered_qty} onChange={(e) => { const lines = [...form.lines]; lines[i] = { ...l, ordered_qty: e.target.value }; setForm({ ...form, lines }); }} /></div>
                  </div>
                ))}
                <button type="button" className="btn-action outline" onClick={() => setForm({ ...form, lines: [...form.lines, { product_id: '', ordered_qty: '' }] })}>+ Add line</button>
                <div className="form-group-pro"><label>Notes</label><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
              </div>
              <div className="modal-footer-pro">
                <button type="button" className="btn-action outline" onClick={() => setCreating(false)}>Cancel</button>
                <button type="submit" className="btn-action primary" disabled={busy}>Create PO</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {grnFor && (
        <div className="modal-overlay" onClick={() => setGrnFor(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '860px' }}>
            <div className="modal-header-pro"><div><h3>Goods Receipt · ASN-{grnFor.asn_id}</h3><p>Accepted units get a batch and a bin; rejected units raise a discrepancy alert</p></div></div>
            <form onSubmit={submitGRN}>
              <div className="modal-body-pro">
                {error && <div className="form-error-pro">{error}</div>}
                <table className="logistics-table">
                  <thead><tr><th>SKU</th><th>Accepted</th><th>Rejected</th><th>Batch number</th><th>Put-away bin</th><th>Expiry</th></tr></thead>
                  <tbody>{grnLines.map((l, i) => (
                    <tr key={l.po_line_id}>
                      <td>{l.sku}<div className="product-cell-desc">{l.remaining} remaining</div></td>
                      <td><input type="number" min="0" style={{ width: '70px' }} value={l.accepted_qty} onChange={(e) => setLine(i, 'accepted_qty', e.target.value)} /></td>
                      <td><input type="number" min="0" style={{ width: '70px' }} value={l.rejected_qty} onChange={(e) => setLine(i, 'rejected_qty', e.target.value)} /></td>
                      <td><input className="font-mono" value={l.batch_number} onChange={(e) => setLine(i, 'batch_number', e.target.value)} /></td>
                      <td><select value={l.bin_id} onChange={(e) => setLine(i, 'bin_id', e.target.value)}>
                        <option value="">Bin</option>{bins.filter((b) => b.storage_type === l.storage_type).map((b) => <option key={b.bin_id} value={b.bin_id}>{b.location_code} ({b.current_fill}/{b.capacity})</option>)}
                      </select></td>
                      <td><input type="date" value={l.expiry_date} onChange={(e) => setLine(i, 'expiry_date', e.target.value)} required={Boolean(l.perishable) && Number(l.accepted_qty) > 0} /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              <div className="modal-footer-pro">
                <button type="button" className="btn-action outline" onClick={() => setGrnFor(null)}>Cancel</button>
                <button type="submit" className="btn-action primary" disabled={busy}>Post GRN</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
