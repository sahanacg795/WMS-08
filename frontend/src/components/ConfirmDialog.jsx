import React from 'react';

export default function ConfirmDialog({ title, message, itemName, onConfirm, onCancel, loading }) {
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
        <div className="modal-header">
          <h3>{title || 'Confirm'}</h3>
          <button className="modal-close" onClick={onCancel}>✕</button>
        </div>
        <div className="modal-body">
          <div className="confirm-body">
            <div className="warn-icon">⚠️</div>
            <p>{message} {itemName && <strong>"{itemName}"</strong>}?</p>
            <p style={{ fontSize: '0.8rem', marginTop: 8, color: 'var(--text-muted)' }}>
              This action cannot be undone.
            </p>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
          <button className="btn btn-danger" onClick={onConfirm} disabled={loading}>
            {loading ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}
