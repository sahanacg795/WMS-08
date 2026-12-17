import React, { useState, useEffect, useCallback } from 'react';
import API from '../api/axios';
import ConfirmDialog from '../components/ConfirmDialog';
import {
  CategoryIcon,
  PlusIcon,
  EditIcon,
  TrashIcon,
  AlertTriangleIcon,
  CheckIcon
} from '../components/Icons';
import { can } from '../permissions';

export default function Categories({ currentUser }) {
  const canEdit = can(currentUser, 'master.write');
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({ name: '', description: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const fetchCategories = useCallback(async () => {
    try {
      const res = await API.get('/categories');
      setCategories(res.data);
    } catch (err) {
      console.error('Fetch failed:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const openModal = (cat) => {
    if (cat === 'add') {
      setForm({ name: '', description: '' });
    } else {
      setForm({ name: cat.name, description: cat.description || '' });
    }
    setError('');
    setModal(cat);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError('Category name is required.');
      return;
    }
    setSaving(true);
    try {
      if (modal && modal.id) {
        await API.put(`/categories/${modal.id}`, form);
        showToast('Category updated');
      } else {
        await API.post('/categories', form);
        showToast('Category created');
      }
      setModal(null);
      fetchCategories();
    } catch (err) {
      setError(err.response?.data?.error || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await API.delete(`/categories/${deleteTarget.id}`);
      showToast('Category deleted');
      setDeleteTarget(null);
      fetchCategories();
    } catch (err) {
      showToast(err.response?.data?.error || 'Delete failed', 'error');
    }
  };

  if (loading) {
    return (
      <div style={{ padding: '60px', textAlign: 'center', color: '#64748b' }}>
        <p>Loading Category Registry...</p>
      </div>
    );
  }

  return (
    <div>
      {/* Page Command Bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '20px'
      }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>
            Grocery Categories
          </h2>
          <p style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '2px' }}>
            Staples, dairy, produce, beverages and other grocery sections
          </p>
        </div>
        {canEdit && (
          <button className="btn-action primary" onClick={() => openModal('add')}>
            <PlusIcon size={15} color="#ffffff" />
            <span>Add Category</span>
          </button>
        )}
      </div>

      {/* Category Cards Grid */}
      <div className="category-pro-grid">
        {categories.map((cat) => (
          <div key={cat.id} className="category-pro-card">
            <div>
              <div className="cat-card-top">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{
                    width: '30px',
                    height: '30px',
                    background: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    borderRadius: '6px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    <CategoryIcon size={15} color="#2563eb" />
                  </div>
                  <h4>{cat.name}</h4>
                </div>
                {canEdit && <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    className="btn-icon-sm"
                    title="Edit Category"
                    onClick={() => openModal(cat)}
                  >
                    <EditIcon size={13} color="#475569" />
                  </button>
                  <button
                    className="btn-icon-sm delete"
                    title="Delete Category"
                    onClick={() => setDeleteTarget(cat)}
                  >
                    <TrashIcon size={13} color="#dc2626" />
                  </button>
                </div>}
              </div>
              <p className="cat-card-desc">
                {cat.description || 'No description provided.'}
              </p>
            </div>

            <div className="cat-card-bottom">
              <span className="cat-item-badge">
                {cat.product_count} active SKU{cat.product_count !== 1 ? 's' : ''}
              </span>
              <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
                ID #{cat.id}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Modal */}
      {modal && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div className="modal-header-pro">
              <div>
                <h3>{modal === 'add' ? 'Add Category' : 'Edit Category'}</h3>
                <p>Group grocery items into sections</p>
              </div>
              <button className="modal-close-btn" onClick={() => setModal(null)}>✕</button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body-pro">
                {error && (
                  <div style={{
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    color: '#dc2626',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    fontSize: '0.8rem',
                    marginBottom: '14px',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}>
                    <AlertTriangleIcon size={14} color="#dc2626" />
                    <span>{error}</span>
                  </div>
                )}
                <div className="form-group-pro">
                  <label>Category Name *</label>
                  <input
                    value={form.name}
                    onChange={(e) => { setForm({ ...form, name: e.target.value }); setError(''); }}
                    placeholder="e.g. Spices & Pulses"
                    autoFocus
                  />
                </div>
                <div className="form-group-pro">
                  <label>Description</label>
                  <textarea
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="What goes in this section..."
                    rows={3}
                  />
                </div>
              </div>
              <div className="modal-footer-pro">
                <button type="button" className="btn-action outline" onClick={() => setModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-action primary" disabled={saving}>
                  {saving ? 'Saving...' : modal === 'add' ? 'Create' : 'Update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {deleteTarget && (
        <ConfirmDialog
          title="Delete Category"
          message="Are you sure you want to remove category"
          itemName={deleteTarget.name}
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className={`toast-banner ${toast.type}`}>
          {toast.type === 'success' ? <CheckIcon size={14} color="#10b981" /> : <AlertTriangleIcon size={14} color="#ef4444" />}
          <span>{toast.msg}</span>
        </div>
      )}
    </div>
  );
}
