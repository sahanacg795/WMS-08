import React, { useCallback, useEffect, useState } from 'react';
import API from '../api/axios';
import { can } from '../permissions';
import { PlusIcon } from '../components/Icons';

// E3: customer orders (UC07-UC10). The backend does the work: allocation
// reserves FEFO stock through E1, dispatch posts STOCK_OUT through E2,
// every status change is audited by E4. This page only calls those APIs.
const STATUS_COLOR = {
  CREATED: 'amber', PICKING: 'amber', PARTIALLY_FULFILLED: 'amber', BACKORDERED: 'red',
  PACKED: 'green', DISPATCHED: 'green', RETURNED: 'green', CANCELLED: 'red',
};
const errText = (err, fallback) => {
  const d = err.response?.data;
  return d ? `${d.error}${d.correlation_id ? ` (ref ${d.correlation_id.slice(0, 8)})` : ''}` : fallback;
};

export default function Orders({ currentUser }) {
  const [orders, setOrders] = useState([]);
  const [queue, setQueue] = useState([]);
  const [products, setProducts] = useState([]);
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ customer_ref: '', priority: 3, delivery_date: '', lines: [{ product_id: '', quantity: '' }] });
  const [returning, setReturning] = useState(null);
  const [ret, setRet] = useState({ quantity: '', reason: '', disposition: 'RESTOCK' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [o, q] = await Promise.all([API.get(`/orders${status ? `?status=${status}` : ''}`), API.get('/orders/queue')]);
    setOrders(o.data);
    setQueue(q.data);
  }, [status]);

  useEffect(() => { load().catch((e) => setError(errText(e, 'Could not load orders'))); }, [load]);
  useEffect(() => { API.get('/products').then((r) => setProducts(r.data)).catch(() => {}); }, []);

  const open = async (id) => {
    setError('');
    try { setSelected((await API.get(`/orders/${id}`)).data); } catch (e) { setError(errText(e, 'Could not load order')); }
  };

  const act = async (label, fn) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await fn();
      setNotice(label);
      await load();
      const id = r?.data?.order_id || selected?.order_id;
      if (id) await open(id);
    } catch (e) { setError(errText(e, `${label} failed`)); }
    setBusy(false);
  };

  const createOrder = async (e) => {
    e.preventDefault();
    const lines = form.lines.filter((l) => l.product_id && l.quantity).map((l) => ({ product_id: Number(l.product_id), quantity: Number(l.quantity) }));
    await act('Order created', async () => {
      const r = await API.post('/orders', { customer_ref: form.customer_ref, priority: Number(form.priority), delivery_date: form.delivery_date || undefined, lines });
      setCreating(false);
      setForm({ customer_ref: '', priority: 3, delivery_date: '', lines: [{ product_id: '', quantity: '' }] });
      return r;
    });
  };

  const submitReturn = async (e) => {
    e.preventDefault();
    await act('Return recorded', async () => {
      const r = await API.post(`/orders/${selected.order_id}/returns`, { line_id: returning.line_id, quantity: Number(ret.quantity), reason: ret.reason, disposition: ret.disposition });
      setReturning(null);
      setRet({ quantity: '', reason: '', disposition: 'RESTOCK' });
      return r;
    });
  };

  const s = selected?.status;
  const openPicks = selected?.picks?.filter((p) => p.status === 'RESERVED').length || 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>Dispatch & Orders</h2>
          <p style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '2px' }}>
            {queue.length} order(s) waiting in the priority queue · allocation reserves stock FEFO, dispatch posts the ledger
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <select className="filter-chip" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {Object.keys(STATUS_COLOR).map((k) => <option key={k} value={k}>{k.replace('_', ' ')}</option>)}
          </select>
          {can(currentUser, 'order.allocate') && (
            <button className="btn-action outline" disabled={busy || !queue.length} onClick={() => act('Next order in the queue allocated', () => API.post('/orders/process-next'))}>
              Process next in queue
            </button>
          )}
          {can(currentUser, 'order.create') && (
            <button className="btn-action primary" onClick={() => setCreating(true)}><PlusIcon size={15} color="#ffffff" /><span>New Order</span></button>
          )}
        </div>
      </div>

      {error && <div className="form-error-pro">{error}</div>}
      {notice && <div style={{ padding: '10px 14px', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '8px', color: '#047857', fontSize: '0.8rem', fontWeight: 600 }}>{notice}</div>}

      <section className="logistics-table-container">
        <div className="table-scroll">
          <table className="logistics-table">
            <thead><tr><th>#</th><th>Customer</th><th>Priority</th><th>Status</th><th style={{ textAlign: 'right' }}>Requested</th><th style={{ textAlign: 'right' }}>Fulfilled</th><th style={{ textAlign: 'right' }}>Backordered</th><th>Created</th></tr></thead>
            <tbody>
              {!orders.length && <tr><td colSpan={8} style={{ textAlign: 'center', padding: '30px', color: '#64748b' }}>No orders yet</td></tr>}
              {orders.map((o) => (
                <tr key={o.order_id} onClick={() => open(o.order_id)} style={{ cursor: 'pointer', background: selected?.order_id === o.order_id ? '#eff6ff' : undefined }}>
                  <td className="font-mono">{o.order_id}</td>
                  <td><div className="product-cell-name">{o.customer_ref}</div><div className="product-cell-desc">{o.line_count} line(s)</div></td>
                  <td>{'★'.repeat(o.priority)}</td>
                  <td><span className={`status-pill ${STATUS_COLOR[o.status]}`}><span className="dot" /><span>{o.status.replace('_', ' ')}</span></span></td>
                  <td style={{ textAlign: 'right' }}>{o.requested_units}</td>
                  <td style={{ textAlign: 'right' }}>{o.fulfilled_units}</td>
                  <td style={{ textAlign: 'right' }}>{o.backordered_units}</td>
                  <td style={{ fontSize: '0.76rem', whiteSpace: 'nowrap' }}>{String(o.created_at).slice(0, 19).replace('T', ' ')}</td>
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
              <h3 style={{ fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>Order {selected.order_id} · {selected.customer_ref}</h3>
              <p style={{ fontSize: '0.76rem', color: '#64748b' }}>Status {selected.status} · created by {selected.created_by_name}{selected.delivery_date ? ` · deliver by ${String(selected.delivery_date).slice(0, 10)}` : ''}</p>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {['CREATED', 'BACKORDERED'].includes(s) && can(currentUser, 'order.allocate') && <button className="btn-action primary" disabled={busy} onClick={() => act('Stock allocated (FEFO)', () => API.post(`/orders/${selected.order_id}/allocate`))}>Allocate stock</button>}
              {['PICKING', 'PARTIALLY_FULFILLED'].includes(s) && openPicks > 0 && can(currentUser, 'order.pick') && <button className="btn-action primary" disabled={busy} onClick={() => act('All open picks confirmed', () => API.post(`/orders/${selected.order_id}/pick`, {}))}>Confirm all picks</button>}
              {['PICKING', 'PARTIALLY_FULFILLED'].includes(s) && openPicks === 0 && can(currentUser, 'order.pack') && <button className="btn-action primary" disabled={busy} onClick={() => act('Order packed', () => API.post(`/orders/${selected.order_id}/pack`))}>Pack</button>}
              {s === 'PACKED' && can(currentUser, 'order.dispatch') && <button className="btn-action primary" disabled={busy} onClick={() => act('Order dispatched; stock-out posted to the ledger', () => API.post(`/orders/${selected.order_id}/dispatch`))}>Dispatch</button>}
              {['CREATED', 'PICKING', 'PARTIALLY_FULFILLED', 'BACKORDERED', 'PACKED'].includes(s) && can(currentUser, 'order.cancel') && <button className="btn-action outline" disabled={busy} onClick={() => act('Order cancelled; reserved stock released', () => API.post(`/orders/${selected.order_id}/cancel`))}>Cancel order</button>}
            </div>
          </div>

          <table className="logistics-table">
            <thead><tr><th>Line</th><th>Product</th><th style={{ textAlign: 'right' }}>Requested</th><th style={{ textAlign: 'right' }}>Allocated</th><th style={{ textAlign: 'right' }}>Fulfilled</th><th style={{ textAlign: 'right' }}>Backordered</th><th style={{ textAlign: 'right' }}>Returned</th><th /></tr></thead>
            <tbody>
              {selected.lines.map((l) => (
                <tr key={l.line_id}>
                  <td className="font-mono">{l.line_id}</td>
                  <td><div className="product-cell-name">{l.product_name}</div><div className="product-cell-desc">{l.sku}</div></td>
                  <td style={{ textAlign: 'right' }}>{l.requested_qty} {l.unit}</td>
                  <td style={{ textAlign: 'right' }}>{l.allocated_qty}</td>
                  <td style={{ textAlign: 'right' }}>{l.fulfilled_qty}</td>
                  <td style={{ textAlign: 'right' }}>{l.backordered_qty}</td>
                  <td style={{ textAlign: 'right' }}>{l.returned_qty}</td>
                  <td>{l.fulfilled_qty > l.returned_qty && can(currentUser, 'order.return') && <button className="btn-action outline" onClick={() => setReturning(l)}>Return</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {selected.picks.length > 0 && (
            <>
              <h4 style={{ fontSize: '0.86rem', fontWeight: 800, margin: '14px 0 6px' }}>Pick list (FEFO)</h4>
              <table className="logistics-table">
                <thead><tr><th>Pick</th><th>Product</th><th>Batch</th><th>Expiry</th><th>Bin</th><th style={{ textAlign: 'right' }}>Qty</th><th>Status</th><th>Picked by</th></tr></thead>
                <tbody>
                  {selected.picks.map((p) => (
                    <tr key={p.pick_id}>
                      <td className="font-mono">{p.pick_id}</td><td>{p.sku}</td>
                      <td className="font-mono" style={{ fontSize: '0.74rem' }}>{p.batch_number}</td>
                      <td>{p.expiry_date ? String(p.expiry_date).slice(0, 10) : '-'}</td>
                      <td>{p.location_code}</td><td style={{ textAlign: 'right' }}>{p.pick_qty}</td>
                      <td><span className="cat-pill">{p.status}</span></td><td>{p.picked_by_name || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {selected.dispatch_notes.length > 0 && (
            <p style={{ fontSize: '0.78rem', color: '#047857', marginTop: '10px' }}>
              Dispatch note(s): {selected.dispatch_notes.map((d) => `#${d.dispatch_id}: ${d.total_units} units (${String(d.dispatched_at).slice(0, 19).replace('T', ' ')})`).join(', ')}
            </p>
          )}
          {selected.returns.length > 0 && (
            <p style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '4px' }}>
              Returns: {selected.returns.map((r) => `${r.quantity} × ${r.sku} (${r.batch_number}) ${r.disposition}`).join('; ')}
            </p>
          )}
        </section>
      )}

      {creating && (
        <div className="modal-overlay" onClick={() => setCreating(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-pro"><div><h3>New Customer Order</h3><p>Order lines are allocated FEFO from free (unreserved) stock</p></div></div>
            <form onSubmit={createOrder}>
              <div className="modal-body-pro">
                {error && <div className="form-error-pro">{error}</div>}
                <div className="form-grid-2">
                  <div className="form-group-pro"><label>Customer reference *</label>
                    <input value={form.customer_ref} onChange={(e) => setForm({ ...form, customer_ref: e.target.value })} placeholder="e.g. Store KA-HB-17" autoFocus /></div>
                  <div className="form-group-pro"><label>Priority (1 low – 5 urgent)</label>
                    <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{[1, 2, 3, 4, 5].map((p) => <option key={p} value={p}>{p}</option>)}</select></div>
                </div>
                <div className="form-group-pro"><label>Delivery date</label>
                  <input type="date" value={form.delivery_date} onChange={(e) => setForm({ ...form, delivery_date: e.target.value })} /></div>
                {form.lines.map((l, i) => (
                  <div className="form-grid-2" key={i}>
                    <div className="form-group-pro"><label>Product</label>
                      <select value={l.product_id} onChange={(e) => { const lines = [...form.lines]; lines[i] = { ...l, product_id: e.target.value }; setForm({ ...form, lines }); }}>
                        <option value="">Select product</option>
                        {products.map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.name} ({p.quantity} {p.unit})</option>)}
                      </select></div>
                    <div className="form-group-pro"><label>Quantity</label>
                      <input type="number" min="1" value={l.quantity} onChange={(e) => { const lines = [...form.lines]; lines[i] = { ...l, quantity: e.target.value }; setForm({ ...form, lines }); }} /></div>
                  </div>
                ))}
                <button type="button" className="btn-action outline" onClick={() => setForm({ ...form, lines: [...form.lines, { product_id: '', quantity: '' }] })}>+ Add line</button>
              </div>
              <div className="modal-footer-pro">
                <button type="button" className="btn-action outline" onClick={() => setCreating(false)}>Cancel</button>
                <button type="submit" className="btn-action primary" disabled={busy}>Create Order</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {returning && (
        <div className="modal-overlay" onClick={() => setReturning(null)}>
          <div className="modal-content modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-pro"><div><h3>Return · {returning.sku}</h3><p>Restock posts a RETURN to the ledger; scrap and hold do not</p></div></div>
            <form onSubmit={submitReturn}>
              <div className="modal-body-pro">
                {error && <div className="form-error-pro">{error}</div>}
                <div className="form-group-pro"><label>Quantity (max {returning.fulfilled_qty - returning.returned_qty})</label>
                  <input type="number" min="1" value={ret.quantity} onChange={(e) => setRet({ ...ret, quantity: e.target.value })} autoFocus /></div>
                <div className="form-group-pro"><label>Reason *</label>
                  <input value={ret.reason} onChange={(e) => setRet({ ...ret, reason: e.target.value })} placeholder="e.g. damaged packaging" /></div>
                <div className="form-group-pro"><label>Disposition</label>
                  <select value={ret.disposition} onChange={(e) => setRet({ ...ret, disposition: e.target.value })}>
                    <option value="RESTOCK">Restock</option><option value="HOLD">Hold</option><option value="SCRAP">Scrap</option>
                  </select></div>
              </div>
              <div className="modal-footer-pro">
                <button type="button" className="btn-action outline" onClick={() => setReturning(null)}>Cancel</button>
                <button type="submit" className="btn-action primary" disabled={busy}>Record Return</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
