import React from 'react';
import { AlertTriangleIcon } from './Icons';

export default function ConfirmDialog({ title, message, itemName, onConfirm, onCancel, loading }) {
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal-content modal-sm" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-modal="true">
        <div className="modal-header-pro">
          <div>
            <h3>{title || 'Confirm'}</h3>
          </div>
          <button type="button" className="modal-close-btn" onClick={onCancel} aria-label="Close">
            <CloseIcon />
          </button>
        </div>

        <div className="modal-body-pro">
          <div className="confirm-body">
            <span className="confirm-icon">
              <AlertTriangleIcon size={22} color="#dc2626" />
            </span>
            <div>
              <p className="confirm-text">
                {message} {itemName && <strong>"{itemName}"</strong>}?
              </p>
              <p className="confirm-hint">This action cannot be undone.</p>
            </div>
          </div>
        </div>

        <div className="modal-footer-pro">
          <button type="button" className="btn-action outline" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn-action danger" onClick={onConfirm} disabled={loading}>
            {loading ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}

function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}
