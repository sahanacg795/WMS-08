import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import API from '../api/axios';
import ProductModal from '../components/ProductModal';
import StockMovementModal from '../components/StockMovementModal';
import { can, canMoveStock } from '../permissions';
import ConfirmDialog from '../components/ConfirmDialog';
import {
  InventoryIcon,
  ShieldCheckIcon,
  AlertTriangleIcon,
  RupeeIcon,
  SearchIcon,
  PlusIcon,
  CopyIcon,
  CheckIcon,
  EditIcon,
  TrashIcon,
  LocationPinIcon,
  TransferIcon
} from '../components/Icons';

const EXPIRY_ALERT_DAYS = 7;

// days_to_expiry comes from the API: negative = expired, null = non-expiring
const expiryState = (p) => {
  if (p.days_to_expiry === null || p.days_to_expiry === undefined) return 'NONE';
  if (p.days_to_expiry < 0) return 'EXPIRED';
  if (p.days_to_expiry <= EXPIRY_ALERT_DAYS) return 'SOON';
  return 'OK';
};

const STORAGE_LABEL = { AMBIENT: 'Ambient', CHILLED: 'Chilled', FROZEN: 'Frozen' };

const formatINR = (val) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(val || 0);

export default function Inventory({ currentUser }) {
  const canEditMaster = can(currentUser, 'master.write');
  const canMove = canMoveStock(currentUser);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  // Filters & Search
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | LOW | OUT | OK | SOON | EXPIRED
  const [sortBy, setSortBy] = useState('updated_at');
  const [sortOrder, setSortOrder] = useState('desc');

  // Modals & Feedback
  const [modal, setModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [stockTarget, setStockTarget] = useState(null);
  const [toast, setToast] = useState(null);
  const [copiedSku, setCopiedSku] = useState(null);

  const searchInputRef = useRef(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === '/' && document.activeElement !== searchInputRef.current) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const fetchData = useCallback(async () => {
    try {
      const [prodRes, catRes, statsRes] = await Promise.all([
        API.get('/products'),
        API.get('/categories'),
        API.get('/products/stats'),
      ]);
      setProducts(prodRes.data);
      setCategories(catRes.data);
      setStats(statsRes.data);
    } catch (err) {
      console.error('Data fetch failed:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredProducts = useMemo(() => {
    return products
      .filter((p) => {
        if (search) {
          const q = search.toLowerCase();
          const matchName = p.name?.toLowerCase().includes(q);
          const matchSku = p.sku?.toLowerCase().includes(q);
          const matchLoc = p.location?.toLowerCase().includes(q);
          const matchBatch = p.batch_no?.toLowerCase().includes(q);
          if (!matchName && !matchSku && !matchLoc && !matchBatch) return false;
        }

        if (selectedCategory !== 'ALL' && p.category_id !== Number(selectedCategory)) {
          return false;
        }

        if (statusFilter === 'LOW') {
          return p.quantity > 0 && p.quantity <= p.min_stock_level;
        }
        if (statusFilter === 'OUT') {
          return p.quantity === 0;
        }
        if (statusFilter === 'OK') {
          return p.quantity > p.min_stock_level;
        }
        if (statusFilter === 'SOON' || statusFilter === 'EXPIRED') {
          return expiryState(p) === statusFilter;
        }

        return true;
      })
      .sort((a, b) => {
        let valA = a[sortBy] ?? '';
        let valB = b[sortBy] ?? '';
        if (typeof valA === 'string') valA = valA.toLowerCase();
        if (typeof valB === 'string') valB = valB.toLowerCase();
        if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
        if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
        return 0;
      });
  }, [products, search, selectedCategory, statusFilter, sortBy, sortOrder]);

  const handleSort = (col) => {
    if (sortBy === col) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(col);
      setSortOrder('asc');
    }
  };

  const copySku = (sku) => {
    navigator.clipboard.writeText(sku);
    setCopiedSku(sku);
    showToast(`Copied SKU ${sku} to clipboard`, 'success');
    setTimeout(() => setCopiedSku(null), 2000);
  };

  const handleSaveProduct = async (formData) => {
    if (modal && modal.id) {
      await API.put(`/products/${modal.id}`, formData);
      showToast('Product specifications updated successfully');
    } else {
      await API.post('/products', formData);
      showToast('New SKU registered in warehouse master');
    }
    setModal(null);
    fetchData();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await API.delete(`/products/${deleteTarget.id}`);
      showToast(`SKU ${deleteTarget.sku} deleted`, 'success');
      setDeleteTarget(null);
      fetchData();
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to delete', 'error');
    }
  };

  // Result of an E2 transaction recorded from the stock movement dialog
  const handleStockDone = (result) => {
    const product = stockTarget;
    setStockTarget(null);
    const where = result.type === 'TRANSFER' ? 'transferred' : `ledger #${result.ledger_id}`;
    showToast(`${product.name}: ${result.type.replace('_', ' ').toLowerCase()} recorded (${where})`);
    fetchData();
  };

  if (loading) {
    return (
      <div style={{ padding: '60px', textAlign: 'center', color: '#64748b' }}>
        <p>Loading grocery inventory...</p>
      </div>
    );
  }

  return (
    <div>
      {/* KPI Row */}
      <section className="kpi-row">
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-title">Active SKU Catalog</span>
            <span className="kpi-icon-pill blue">
              <InventoryIcon size={16} color="#2563eb" />
            </span>
          </div>
          <div className="kpi-val">{stats?.totalProducts ?? 0}</div>
          <div className="kpi-footer">
            <span className="trend-badge green">✓ Live</span>
            <span>Catalog items indexed</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-title">In-Stock Sufficiency</span>
            <span className="kpi-icon-pill green">
              <ShieldCheckIcon size={16} color="#059669" />
            </span>
          </div>
          <div className="kpi-val">{stats?.inStock ?? 0}</div>
          <div className="kpi-footer">
            <span className="trend-badge green">
              {stats?.totalProducts ? Math.round((stats.inStock / stats.totalProducts) * 100) : 100}%
            </span>
            <span>Stock sufficiency rate</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-title">Attention / Low Stock</span>
            <span className="kpi-icon-pill amber">
              <AlertTriangleIcon size={16} color="#d97706" />
            </span>
          </div>
          <div className="kpi-val">{stats?.lowStock ?? 0}</div>
          <div className="kpi-footer">
            <span className={`trend-badge ${stats?.lowStock > 0 ? 'amber' : 'green'}`}>
              {stats?.lowStock > 0 ? 'Action Needed' : 'Nominal'}
            </span>
            <span>At or below min threshold</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-title">Total Valuation (INR)</span>
            <span className="kpi-icon-pill indigo">
              <RupeeIcon size={16} color="#7c3aed" />
            </span>
          </div>
          <div className="kpi-val">{formatINR(stats?.totalInventoryValue)}</div>
          <div className="kpi-footer">
            <span className="trend-badge blue">Hub Assets</span>
            <span>Calculated live across bins</span>
          </div>
        </div>
      </section>

      {/* Interactive Command & Filter Bar */}
      <section className="control-bar">
        {/* Search Field with "/" shortcut */}
        <div className="search-field">
          <span className="search-ico" style={{ display: 'flex', alignItems: 'center' }}>
            <SearchIcon size={15} color="#94a3b8" />
          </span>
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Search SKU, item, batch or location..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="kbd-hint">/</span>
        </div>

        {/* Filter Chips */}
        <div className="filter-chips-row">
          <button
            className={`filter-chip ${statusFilter === 'ALL' && selectedCategory === 'ALL' ? 'active' : ''}`}
            onClick={() => { setStatusFilter('ALL'); setSelectedCategory('ALL'); }}
          >
            All Items <span className="chip-count">{products.length}</span>
          </button>
          <button
            className={`filter-chip ${statusFilter === 'LOW' ? 'active' : ''}`}
            onClick={() => setStatusFilter(statusFilter === 'LOW' ? 'ALL' : 'LOW')}
          >
            <AlertTriangleIcon size={13} color={statusFilter === 'LOW' ? '#ffffff' : '#d97706'} /> Low Stock <span className="chip-count">{stats?.lowStock || 0}</span>
          </button>
          <button
            className={`filter-chip ${statusFilter === 'OUT' ? 'active' : ''}`}
            onClick={() => setStatusFilter(statusFilter === 'OUT' ? 'ALL' : 'OUT')}
          >
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#dc2626', display: 'inline-block' }} /> Out of Stock <span className="chip-count">{stats?.outOfStock || 0}</span>
          </button>
          <button
            className={`filter-chip ${statusFilter === 'SOON' ? 'active' : ''}`}
            onClick={() => setStatusFilter(statusFilter === 'SOON' ? 'ALL' : 'SOON')}
          >
            Expiring in {EXPIRY_ALERT_DAYS}d <span className="chip-count">{products.filter((p) => expiryState(p) === 'SOON').length}</span>
          </button>
          <button
            className={`filter-chip ${statusFilter === 'EXPIRED' ? 'active' : ''}`}
            onClick={() => setStatusFilter(statusFilter === 'EXPIRED' ? 'ALL' : 'EXPIRED')}
          >
            Expired <span className="chip-count">{products.filter((p) => expiryState(p) === 'EXPIRED').length}</span>
          </button>

          {/* Category Dropdown */}
          <select
            className="filter-chip"
            style={{ cursor: 'pointer', paddingRight: '20px' }}
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
          >
            <option value="ALL">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        {/* Action Button */}
        {canEditMaster && (
          <div>
            <button className="btn-action primary" onClick={() => setModal('add')}>
              <PlusIcon size={15} color="#ffffff" />
              <span>Register SKU</span>
            </button>
          </div>
        )}
      </section>

      {/* High-Density Logistics Table */}
      <section className="logistics-table-container">
        <div className="table-scroll">
          <table className="logistics-table">
            <thead>
              <tr>
                <th className="sortable" onClick={() => handleSort('sku')}>
                  SKU Code {sortBy === 'sku' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th className="sortable" onClick={() => handleSort('name')}>
                  Item & Description {sortBy === 'name' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th>Category</th>
                <th className="sortable" onClick={() => handleSort('location')}>
                  Warehouse Location {sortBy === 'location' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th className="sortable" style={{ textAlign: 'right' }} onClick={() => handleSort('price')}>
                  Unit Price {sortBy === 'price' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th className="sortable" style={{ minWidth: '130px' }} onClick={() => handleSort('quantity')}>
                  Stock Level {sortBy === 'quantity' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th className="sortable" onClick={() => handleSort('expiry_date')}>
                  Next Expiry / Batch {sortBy === 'expiry_date' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: '48px 20px', color: '#64748b' }}>
                    <div style={{ marginBottom: '8px' }}>
                      <InventoryIcon size={32} color="#94a3b8" />
                    </div>
                    <div style={{ fontWeight: 600 }}>No grocery items match these filters</div>
                    <div style={{ fontSize: '0.75rem', marginTop: '4px' }}>Try resetting your filter chips or search query.</div>
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const isOut = p.quantity === 0;
                  const isLow = !isOut && p.quantity <= p.min_stock_level;
                  const fillPct = Math.min(100, Math.round((p.quantity / (p.min_stock_level * 2 || 20)) * 100));
                  const fillClass = isOut ? 'red' : isLow ? 'amber' : 'green';
                  const exp = expiryState(p);
                  const isExpired = exp === 'EXPIRED';

                  return (
                    <tr
                      key={p.id}
                      className={isOut || isExpired ? 'row-out-stock' : isLow || exp === 'SOON' ? 'row-low-stock' : ''}
                    >
                      {/* SKU Badge */}
                      <td>
                        <span
                          className="sku-badge"
                          onClick={() => copySku(p.sku)}
                          title="Click to copy SKU"
                        >
                          {p.sku}
                          <span className="sku-copy-ico" style={{ display: 'flex', alignItems: 'center' }}>
                            {copiedSku === p.sku ? (
                              <CheckIcon size={12} color="#059669" />
                            ) : (
                              <CopyIcon size={12} color="#64748b" />
                            )}
                          </span>
                        </span>
                      </td>

                      {/* Commodity Name & Spec */}
                      <td>
                        <div className="product-cell-name">{p.name}</div>
                        {p.description && (
                          <div className="product-cell-desc" title={p.description}>
                            {p.description}
                          </div>
                        )}
                      </td>

                      {/* Category Pill */}
                      <td>
                        {p.category_name ? (
                          <span className="cat-pill">{p.category_name}</span>
                        ) : (
                          <span style={{ color: '#94a3b8' }}>—</span>
                        )}
                      </td>

                      {/* Warehouse Rack / Aisle Tag */}
                      <td>
                        <span className="wh-location-tag">
                          <LocationPinIcon size={13} color="#64748b" />
                          <span>{p.location || 'No stock'}</span>
                        </span>
                        <div style={{ fontSize: '0.66rem', color: '#64748b', marginTop: '3px' }}>
                          {STORAGE_LABEL[p.storage_type] || p.storage_type}{p.is_perishable ? ' · Perishable' : ''}
                        </div>
                      </td>

                      {/* Unit Price */}
                      <td style={{ textAlign: 'right' }}>
                        <span className="price-inr">{formatINR(p.price)}</span>
                      </td>

                      {/* Stock Level Sufficiency Meter */}
                      <td>
                        <div className="stock-meter-wrap">
                          <div className="stock-meter-labels">
                            <span>{p.quantity} {p.unit}</span>
                            <span style={{ color: '#64748b', fontSize: '0.68rem' }}>
                              Min: {p.min_stock_level}
                            </span>
                          </div>
                          <div className="stock-meter-bar">
                            <div
                              className={`stock-meter-fill ${fillClass}`}
                              style={{ width: `${Math.max(8, fillPct)}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      {/* Expiry & Batch */}
                      <td>
                        {p.expiry_date ? (
                          <>
                            <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#1e293b' }}>{p.expiry_date}</div>
                            <div style={{
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              color: isExpired ? '#dc2626' : exp === 'SOON' ? '#d97706' : '#059669'
                            }}>
                              {isExpired
                                ? `Expired ${-p.days_to_expiry}d ago`
                                : p.days_to_expiry === 0 ? 'Expires today' : `${p.days_to_expiry}d left`}
                            </div>
                          </>
                        ) : (
                          <span style={{ color: '#94a3b8', fontSize: '0.75rem' }}>No expiry</span>
                        )}
                        {p.batch_no && (
                          <div className="font-mono" style={{ fontSize: '0.64rem', color: '#64748b', marginTop: '2px' }}>{p.batch_no}</div>
                        )}
                      </td>

                      {/* Status Dot Pill */}
                      <td>
                        <span className={`status-pill ${isExpired ? 'red' : fillClass}`}>
                          <span className="dot" />
                          <span>{isExpired ? 'Expired' : isOut ? 'Out of Stock' : isLow ? 'Low Stock' : 'Healthy'}</span>
                        </span>
                      </td>

                      {/* Inline Actions */}
                      <td style={{ textAlign: 'right' }}>
                        <div className="row-actions">
                          {canMove && (
                            <button
                              className="btn-icon-sm"
                              title="Move stock (receive, dispatch, adjust, transfer)"
                              onClick={() => setStockTarget(p)}
                            >
                              <TransferIcon size={13} color="#2563eb" />
                            </button>
                          )}
                          {canEditMaster && (
                            <button
                              className="btn-icon-sm"
                              title="Edit Item Details"
                              onClick={() => setModal(p)}
                            >
                              <EditIcon size={13} color="#475569" />
                            </button>
                          )}
                          {canEditMaster && (
                            <button
                              className="btn-icon-sm delete"
                              title="Delete SKU"
                              onClick={() => setDeleteTarget(p)}
                            >
                              <TrashIcon size={13} color="#dc2626" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Product Add/Edit Modal */}
      {modal && (
        <ProductModal
          product={modal === 'add' ? null : modal}
          categories={categories}
          onSave={handleSaveProduct}
          onClose={() => setModal(null)}
        />
      )}

      {/* Stock movement (E2 transaction) */}
      {stockTarget && (
        <StockMovementModal
          product={stockTarget}
          currentUser={currentUser}
          onDone={handleStockDone}
          onClose={() => setStockTarget(null)}
        />
      )}

      {/* Confirm Delete Dialog */}
      {deleteTarget && (
        <ConfirmDialog
          title="De-register SKU"
          message="Are you sure you want to remove"
          itemName={`${deleteTarget.sku} - ${deleteTarget.name}`}
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {/* Feedback Toast */}
      {toast && (
        <div className={`toast-banner ${toast.type}`}>
          {toast.type === 'success' ? <CheckIcon size={14} color="#10b981" /> : <AlertTriangleIcon size={14} color="#ef4444" />}
          <span>{toast.msg}</span>
        </div>
      )}
    </div>
  );
}
