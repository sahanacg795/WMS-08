import React, { useState, useEffect } from 'react';

const UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'pack', 'pouch', 'bag', 'box', 'tray', 'tin', 'jar', 'cup', 'dozen'];

export default function ProductModal({ product, categories, onSave, onClose }) {
  const isEdit = Boolean(product);
  const [form, setForm] = useState({
    sku: '',
    name: '',
    description: '',
    price: '',
    quantity: '',
    min_stock_level: '10',
    location: '',
    category_id: '',
    unit: 'pcs',
    batch_no: '',
    expiry_date: '',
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
        quantity: product.quantity?.toString() || '',
        min_stock_level: product.min_stock_level?.toString() || '10',
        location: product.location || '',
        category_id: product.category_id?.toString() || '',
        unit: product.unit || 'pcs',
        batch_no: product.batch_no || '',
        expiry_date: product.expiry_date || '',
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

  const handleQuickLocation = (loc) => {
    setForm({ ...form, location: loc });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.sku.trim() || !form.name.trim()) {
      setError('SKU and Item Name are required fields.');
      return;
    }
    if (form.is_perishable && !form.expiry_date) {
      setError('Perishable items need an expiry date.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        ...form,
        price: parseFloat(form.price) || 0,
        quantity: parseInt(form.quantity, 10) || 0,
        min_stock_level: parseInt(form.min_stock_level, 10) || 10,
        category_id: form.category_id ? parseInt(form.category_id, 10) : null,
        batch_no: form.batch_no.trim() || null,
        expiry_date: form.expiry_date || null,
        is_perishable: form.is_perishable ? 1 : 0,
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
            <h3>{isEdit ? 'Update SKU Specification' : 'Register New Warehouse SKU'}</h3>
            <p>Facility: Hubballi Grocery Warehouse</p>
          </div>
          <button className="modal-close-btn" onClick={onClose}>✕</button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body-pro">
            {error && (
              <div style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#dc2626',
                padding: '10px 14px',
                borderRadius: '6px',
                fontSize: '0.8rem',
                marginBottom: '16px',
                fontWeight: 600
              }}>
                ⚠️ {error}
              </div>
            )}

            <div className="form-grid-2">
              <div className="form-group-pro">
                <label>SKU Code *</label>
                <input
                  name="sku"
                  className="font-mono"
                  value={form.sku}
                  onChange={handleChange}
                  placeholder="e.g. GRO-DAI-006"
                  autoFocus
                />
              </div>

              <div className="form-group-pro">
                <label>Grocery Category</label>
                <select name="category_id" value={form.category_id} onChange={handleChange}>
                  <option value="">— Select Category —</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-group-pro">
              <label>Item Name *</label>
              <input
                name="name"
                value={form.name}
                onChange={handleChange}
                placeholder="e.g. Toned Milk 500 ml"
              />
            </div>

            <div className="form-group-pro">
              <label>Description & Pack Size</label>
              <textarea
                name="description"
                value={form.description}
                onChange={handleChange}
                placeholder="Pack size, variety, grade..."
                rows={2}
              />
            </div>

            <div className="form-grid-2">
              <div className="form-group-pro">
                <label>Price per Unit (₹ INR)</label>
                <input
                  name="price"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.price}
                  onChange={handleChange}
                  placeholder="0.00"
                />
              </div>

              <div className="form-group-pro">
                <label>Current Physical Stock</label>
                <input
                  name="quantity"
                  type="number"
                  min="0"
                  value={form.quantity}
                  onChange={handleChange}
                  placeholder="0"
                />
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

            <div className="form-grid-2">
              <div className="form-group-pro">
                <label>Batch / Lot No.</label>
                <input
                  name="batch_no"
                  className="font-mono"
                  value={form.batch_no}
                  onChange={handleChange}
                  placeholder="e.g. B-MLK-1117B"
                />
              </div>

              <div className="form-group-pro">
                <label>Expiry Date{form.is_perishable ? ' *' : ''}</label>
                <input
                  name="expiry_date"
                  type="date"
                  value={form.expiry_date}
                  onChange={handleChange}
                />
              </div>
            </div>

            <label className="form-check-pro">
              <input
                type="checkbox"
                name="is_perishable"
                checked={form.is_perishable}
                onChange={handleChange}
              />
              Perishable item (short shelf life, expiry date required)
            </label>

            <div className="form-grid-2">
              <div className="form-group-pro">
                <label>Minimum Stock Threshold</label>
                <input
                  name="min_stock_level"
                  type="number"
                  min="0"
                  value={form.min_stock_level}
                  onChange={handleChange}
                  placeholder="10"
                />
              </div>

              <div className="form-group-pro">
                <label>Warehouse Bin / Rack Location</label>
                <input
                  name="location"
                  value={form.location}
                  onChange={handleChange}
                  placeholder="e.g. Cold Room - Rack 2"
                />
              </div>
            </div>

            {/* Quick location chips */}
            <div style={{ marginTop: '-4px', marginBottom: '12px' }}>
              <span style={{ fontSize: '0.7rem', color: '#64748b', marginRight: '6px' }}>Quick assign:</span>
              {['Dry Store A - Bay 1', 'Cold Room - Rack 1', 'Freezer - Rack 1'].map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => handleQuickLocation(loc)}
                  style={{
                    background: '#f1f5f9',
                    border: '1px solid #e2e8f0',
                    fontSize: '0.68rem',
                    padding: '2px 7px',
                    borderRadius: '4px',
                    marginRight: '6px',
                    cursor: 'pointer',
                    color: '#334155'
                  }}
                >
                  {loc}
                </button>
              ))}
            </div>
          </div>

          <div className="modal-footer-pro">
            <button type="button" className="btn-action outline" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-action primary" disabled={saving}>
              {saving ? 'Saving...' : isEdit ? 'Update SKU' : 'Register SKU'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
