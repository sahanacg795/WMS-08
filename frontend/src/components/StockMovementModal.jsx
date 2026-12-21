import React, { useEffect, useMemo, useState } from 'react';
import API, { newIdempotencyKey } from '../api/axios';
import { can } from '../permissions';

// Every stock change goes through E2: POST /api/transactions.
// One idempotency key per dialog, so a double-click or retry is applied once.
const TYPE_LABELS = {
  STOCK_IN: 'Receive (stock-in)',
  STOCK_OUT: 'Dispatch (stock-out)',
  ADJUSTMENT: 'Adjust (damage / count)',
  TRANSFER: 'Transfer between bins',
  RETURN: 'Customer return',
};

const errorText = (err, fallback) => err.response?.data?.error || err.message || fallback;

export default function StockMovementModal({ product, currentUser, onDone, onClose }) {
  const allowed = Object.keys(TYPE_LABELS).filter((t) => can(currentUser, `txn.${t}`));
  const [type, setType] = useState(allowed[0]);
  const [idemKey] = useState(newIdempotencyKey);

  const [availability, setAvailability] = useState(null); // batches with stock, FEFO order
  const [allBatches, setAllBatches] = useState([]);       // incl. empty, for stock-in
  const [bins, setBins] = useState([]);

  const [source, setSource] = useState('');         // "batchId:binId" for outbound legs
  const [batchMode, setBatchMode] = useState('existing');
  const [batchId, setBatchId] = useState('');
  const [newBatch, setNewBatch] = useState({ batch_number: '', manufacture_date: '', expiry_date: '', bin_id: '' });
  const [toBin, setToBin] = useState('');
  const [quantity, setQuantity] = useState('');
  const [direction, setDirection] = useState(-1);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      API.get(`/stock/availability?product_id=${product.id}`),
      API.get(`/batches?product_id=${product.id}&include_empty=true`),
      API.get(`/bins?storage_type=${product.storage_type}`),
    ]).then(([a, b, bn]) => {
      setAvailability(a.data);
      setAllBatches(b.data);
      setBins(bn.data);
      const firstSellable = a.data.batches.find((x) => !x.is_expired);
      if (firstSellable) setSource(`${firstSellable.batch_id}:${firstSellable.bin_id}`);
      if (b.data[0]) setBatchId(String(b.data[0].batch_id));
      if (!b.data.length) setBatchMode('new');
      if (bn.data[0]) setNewBatch((nb) => ({ ...nb, bin_id: String(bn.data[0].bin_id) }));
    }).catch((err) => setError(errorText(err, 'Could not load stock details')));
  }, [product.id, product.storage_type]);

  const inbound = type === 'STOCK_IN' || type === 'RETURN';
  const canCreateBatch = can(currentUser, 'batch.write');
  const sourceBatch = useMemo(() => {
    const [b, bin] = source.split(':').map(Number);
    return availability?.batches.find((x) => x.batch_id === b && x.bin_id === bin);
  }, [source, availability]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const qty = parseInt(quantity, 10);
    if (!qty || qty <= 0) return setError('Enter a quantity greater than zero.');
    setSaving(true);
    try {
      let body;
      if (inbound) {
        let id = Number(batchId);
        if (batchMode === 'new') {
          const created = await API.post('/batches', {
            product_id: product.id,
            batch_number: newBatch.batch_number.trim(),
            manufacture_date: newBatch.manufacture_date || undefined,
            expiry_date: newBatch.expiry_date || undefined,
            bin_id: Number(newBatch.bin_id),
          });
          id = created.data.batch_id;
          // If the stock-in below fails, a retry reuses this batch instead of re-creating it
          setAllBatches((list) => [...list, created.data]);
          setBatchId(String(id));
          setBatchMode('existing');
        }
        const batch = allBatches.find((b) => b.batch_id === id);
        body = { type, product_id: product.id, batch_id: id, bin_id: batch ? batch.bin_id : Number(newBatch.bin_id), quantity: qty };
      } else {
        if (!sourceBatch) throw new Error('Choose the batch and bin to take stock from.');
        body = { type, product_id: product.id, batch_id: sourceBatch.batch_id, bin_id: sourceBatch.bin_id, quantity: qty };
        if (type === 'ADJUSTMENT') body.quantity = qty * direction;
        if (type === 'TRANSFER') body.to_bin_id = Number(toBin);
      }
      if (type === 'ADJUSTMENT' || reason.trim()) body.reason = reason.trim();
      const res = await API.post('/transactions', { ...body, idempotency_key: idemKey });
      onDone(res.data);
    } catch (err) {
      // A retry of a request that already committed returns 409 with the
      // original result: that is a success, not an error (mentor item 32).
      if (err.response?.status === 409 && err.response.data?.original) return onDone(err.response.data.original);
      setError(errorText(err, 'Stock movement failed'));
      setSaving(false);
    }
  };

  const field = (label, control) => (
    <div className="form-group-pro">
      <label>{label}</label>
      {control}
    </div>
  );

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-pro">
          <div>
            <h3>Stock movement: {product.name}</h3>
            <p>{product.sku} · {availability ? `${availability.available_qty} ${product.unit} in stock` : 'loading...'} · recorded in the stock ledger</p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>

        <form onSubmit={submit}>
          <div className="modal-body-pro">
            {error && <div className="form-error-pro">{error}</div>}
            {!allowed.length && <div className="form-error-pro">Your role ({currentUser.role}) cannot move stock.</div>}

            {field('Movement type', (
              <select value={type} onChange={(e) => { setType(e.target.value); setError(''); }}>
                {allowed.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
              </select>
            ))}

            {inbound && (
              <>
                <div className="segmented-pro">
                  <button type="button" className={batchMode === 'existing' ? 'active' : ''} onClick={() => setBatchMode('existing')} disabled={!allBatches.length}>Existing batch</button>
                  <button type="button" className={batchMode === 'new' ? 'active' : ''} onClick={() => setBatchMode('new')} disabled={!canCreateBatch}>New batch</button>
                </div>
                {batchMode === 'existing' ? field('Batch (bin)', (
                  <select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                    {allBatches.map((b) => (
                      <option key={b.batch_id} value={b.batch_id}>
                        {b.batch_number} @ {b.location_code} · {b.quantity} {product.unit}{b.expiry_date ? ` · exp ${b.expiry_date}` : ''}
                      </option>
                    ))}
                  </select>
                )) : (
                  <>
                    <div className="form-grid-2">
                      {field('Batch number *', <input className="font-mono" value={newBatch.batch_number} onChange={(e) => setNewBatch({ ...newBatch, batch_number: e.target.value })} placeholder="e.g. B-MLK-1120A" />)}
                      {field('Put-away bin *', (
                        <select value={newBatch.bin_id} onChange={(e) => setNewBatch({ ...newBatch, bin_id: e.target.value })}>
                          {bins.map((b) => <option key={b.bin_id} value={b.bin_id}>{b.location_code} · {b.current_fill}/{b.capacity}</option>)}
                        </select>
                      ))}
                    </div>
                    <div className="form-grid-2">
                      {field('Manufacture date', <input type="date" value={newBatch.manufacture_date} onChange={(e) => setNewBatch({ ...newBatch, manufacture_date: e.target.value })} />)}
                      {field(`Expiry date${product.is_perishable ? ' *' : ''}`, <input type="date" value={newBatch.expiry_date} onChange={(e) => setNewBatch({ ...newBatch, expiry_date: e.target.value })} />)}
                    </div>
                  </>
                )}
              </>
            )}

            {!inbound && field('From batch @ bin (FEFO order: earliest expiry first)', (
              <select value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">Select...</option>
                {(availability?.batches || []).map((b) => (
                  <option key={`${b.batch_id}:${b.bin_id}`} value={`${b.batch_id}:${b.bin_id}`} disabled={type === 'STOCK_OUT' && b.is_expired}>
                    {b.batch_number} @ {b.location_code} · {b.qty} {product.unit}
                    {b.expiry_date ? ` · ${b.is_expired ? 'EXPIRED' : `exp ${b.expiry_date}`}` : ''}
                  </option>
                ))}
              </select>
            ))}

            {type === 'TRANSFER' && field('To bin', (
              <select value={toBin} onChange={(e) => setToBin(e.target.value)}>
                <option value="">Select destination...</option>
                {bins.filter((b) => !sourceBatch || b.bin_id !== sourceBatch.bin_id).map((b) => (
                  <option key={b.bin_id} value={b.bin_id}>{b.location_code} · {b.zone_name} · {b.current_fill}/{b.capacity}</option>
                ))}
              </select>
            ))}

            <div className="form-grid-2">
              {field(`Quantity (${product.unit}) *`, <input type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="0" />)}
              {type === 'ADJUSTMENT' ? field('Direction', (
                <select value={direction} onChange={(e) => setDirection(Number(e.target.value))}>
                  <option value={-1}>Decrease (damage, loss, write-off)</option>
                  <option value={1}>Increase (count correction)</option>
                </select>
              )) : field('Note (optional, saved in the ledger)', <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. received against GRN-104" />)}
            </div>
            {type === 'ADJUSTMENT' && field('Reason *', <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. 4 packs damaged in handling" />)}
          </div>

          <div className="modal-footer-pro">
            <button type="button" className="btn-action outline" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-action primary" disabled={saving || !allowed.length || !availability}>
              {saving ? 'Recording...' : 'Record movement'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
