import React, { useState, useEffect } from 'react';

// E1 product master data only (Sprint 1 FR1: users maintain product details,
// not stock quantities). Stock enters and leaves through E2 stock movements.
const UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'pack', 'pouch', 'bag', 'box', 'tray', 'tin', 'jar', 'cup', 'dozen'];

export default function ProductModal({ product, categories, onSave, onClose }) {
  const isEdit = Boolean(product);
  const [form, setForm] = useState({
    sku: '',
    name: '',
    description: '',
    price: '',
    reorder_level: '10',
    category_id: '',
    unit: 'pcs',
    is_perishable: false,
    storage_type: 'AMBIENT',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (product) {
      setForm({
        sku: product.sku || '',
        name: product.name || '',
        description: product.description || '',
        price: product.price?.toString() || '',
        reorder_level: product.reorder_level?.toString() || '10',
        category_id: product.category_id?.toString() || '',
        unit: product.unit || 'pcs',
        is_perishable: Boolean(product.is_perishable),
        storage_type: product.storage_type || 'AMBIENT',
      });
    }
  }, [product]);

  const handleChange = (e) => {
    const { name, type, checked, value } = e.target;
    setForm({ ...form, [name]: type === 'checkbox' ? checked : value });
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.sku.trim() || !form.name.trim()) {
      setError('SKU and Item Name are required fields.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        sku: form.sku.trim(),
        name: form.name.trim(),
        description: form.description,
        price: parseFloat(form.price) || 0,
        reorder_level: parseInt(form.reorder_level, 10) || 0,
        category_id: form.category_id ? parseInt(form.category_id, 10) : null,
        unit: form.unit,
        is_perishable: form.is_perishable ? 1 : 0,
        storage_type: form.storage_type,
      });
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Save failed');
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-pro">
          <div>
            <h3>{isEdit ? 'Update Product Details' : 'Register New Grocery SKU'}</h3>
            <p>Product master data. Stock is added with "Move stock" (recorded in the ledger).</p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body-pro">
            {error && <div className="form-error-pro">{error}</div>}

            <div className="form-grid-2">
              <div className="form-group-pro">
                <label>SKU Code *</label>
                <input name="sku" className="font-mono" value={form.sku} onChange={handleChange} placeholder="e.g. GRO-DAI-006" autoFocus />
              </div>
              <div className="form-group-pro">
                <label>Grocery Category</label>
                <select name="category_id" value={form.category_id} onChange={handleChange}>
                  <option value="">- Select Category -</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            </div>

            <div className="form-group-pro">
              <label>Item Name *</label>
              <input name="name" value={form.name} onChange={handleChange} placeholder="e.g. Toned Milk 500 ml" />
            </div>

            <div className="form-group-pro">
              <label>Description & Pack Size</label>
              <textarea name="description" value={form.description} onChange={handleChange} placeholder="Pack size, variety, grade..." rows={2} />
            </div>

            <div className="form-grid-2">
              <div className="form-group-pro">
                <label>Price per Unit (₹ INR)</label>
                <input name="price" type="number" step="0.01" min="0" value={form.price} onChange={handleChange} placeholder="0.00" />
              </div>
              <div className="form-group-pro">
                <label>Reorder Level *</label>
                <input name="reorder_level" type="number" min="1" value={form.reorder_level} onChange={handleChange} placeholder="10" />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-group-pro">
                <label>Unit of Measure</label>
                <select name="unit" value={form.unit} onChange={handleChange}>
                  {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
              <div className="form-group-pro">
                <label>Storage Type</label>
                <select name="storage_type" value={form.storage_type} onChange={handleChange}>
                  <option value="AMBIENT">Ambient (dry store)</option>
                  <option value="CHILLED">Chilled (cold room)</option>
                  <option value="FROZEN">Frozen (freezer)</option>
                </select>
              </div>
            </div>

            <label className="form-check-pro">
              <input type="checkbox" name="is_perishable" checked={form.is_perishable} onChange={handleChange} />
              Perishable item (every batch must have an expiry date)
            </label>
          </div>

          <div className="modal-footer-pro">
            <button type="button" className="btn-action outline" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-action primary" disabled={saving}>
              {saving ? 'Saving...' : isEdit ? 'Update Product' : 'Register SKU'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
