import React, { useState, useEffect } from 'react';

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
      });
    }
  }, [product]);

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
    setError('');
  };

  const handleQuickLocation = (loc) => {
    setForm({ ...form, location: loc });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.sku.trim() || !form.name.trim()) {
      setError('SKU and Commodity Name are required fields.');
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
            <p>Facility: Hubballi Central Logistics & Warehousing Hub</p>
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
                  placeholder="e.g. HUB-AGR-005"
                  autoFocus
                />
              </div>

              <div className="form-group-pro">
                <label>Commodity Category</label>
                <select name="category_id" value={form.category_id} onChange={handleChange}>
                  <option value="">— Select Category —</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-group-pro">
              <label>Commodity / Item Name *</label>
              <input
                name="name"
                value={form.name}
                onChange={handleChange}
                placeholder="e.g. Byadgi Premium Red Chilli Bales"
              />
            </div>

            <div className="form-group-pro">
              <label>Description & Packaging Specification</label>
              <textarea
                name="description"
                value={form.description}
                onChange={handleChange}
                placeholder="Packaging type, lot details, quality grade..."
                rows={2}
              />
            </div>

            <div className="form-grid-2">
              <div className="form-group-pro">
                <label>Unit Valuation (₹ INR)</label>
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
                  placeholder="e.g. Aisle A — Bay 4"
                />
              </div>
            </div>

            {/* Quick location chips */}
            <div style={{ marginTop: '-4px', marginBottom: '12px' }}>
              <span style={{ fontSize: '0.7rem', color: '#64748b', marginRight: '6px' }}>Quick assign:</span>
              {['Aisle A — Bay 1', 'Aisle B — Bay 2', 'Aisle C — Bay 3', 'Aisle D — Bay 1'].map((loc) => (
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
