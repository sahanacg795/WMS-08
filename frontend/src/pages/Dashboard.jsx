import React, { useState, useEffect } from 'react';
import API from '../api/axios';
import {
  InventoryIcon,
  ShieldCheckIcon,
  AlertTriangleIcon,
  RupeeIcon,
  LocationPinIcon,
  ClockIcon
} from '../components/Icons';

const STORAGE_ZONES = {
  AMBIENT: { label: 'Dry Store', area: 'Ambient: staples, oils, packaged', color: '#f59e0b' },
  CHILLED: { label: 'Cold Room', area: 'Chilled: dairy, fruits & vegetables', color: '#0284c7' },
  FROZEN:  { label: 'Freezer',   area: 'Frozen: peas, corn, snacks', color: '#8b5cf6' },
};

const formatINR = (val) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(val || 0);

export default function Dashboard({ onNavigate }) {
  const [stats, setStats] = useState(null);
  const [products, setProducts] = useState([]);
  const [categoriesList, setCategoriesList] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        const [statsRes, prodRes, catRes] = await Promise.all([
          API.get('/products/stats'),
          API.get('/products'),
          API.get('/categories'),
        ]);
        setStats(statsRes.data);
        setProducts(prodRes.data);
        setCategoriesList(catRes.data);
      } catch (err) {
        console.error('Failed to load dashboard:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchDashboard();
  }, []);

  if (loading) {
    return (
      <div style={{ padding: '60px', textAlign: 'center', color: '#64748b' }}>
        <p>Loading Operations Command Dashboard...</p>
      </div>
    );
  }

  const totalValuation = stats?.totalInventoryValue || 1;

  // Derive category breakdown with live valuation fallback
  const categories = categoriesList.map((cat) => {
    const catProducts = products.filter((p) => p.category_id === cat.id);
    const valuation = catProducts.reduce((sum, p) => sum + (p.price * p.quantity), 0);
    return {
      id: cat.id,
      name: cat.name,
      count: catProducts.length,
      valuation,
    };
  }).sort((a, b) => b.valuation - a.valuation);

  const lowStockItems = products
    .filter((p) => p.quantity <= p.min_stock_level)
    .sort((a, b) => a.quantity - b.quantity);

  const recentItems = [...products]
    .sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at))
    .slice(0, 6);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {/* ── Hub Operational Hero Tile (Clean Modern Slate with Royal Blue Accent) ── */}
      <div className="hero-tile">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
            <span style={{
              background: '#2563eb',
              color: '#ffffff',
              fontSize: '0.72rem',
              fontWeight: 800,
              padding: '4px 10px',
              borderRadius: '6px',
              letterSpacing: '0.04em'
            }}>
              HUB-WH-01
            </span>
            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b' }}>
              Grocery Distribution Network, Karnataka
            </span>
          </div>
          <h2 style={{ fontSize: '1.55rem', fontWeight: 800, letterSpacing: '-0.02em', color: '#0f172a', margin: 0 }}>
            Hubballi Grocery Warehouse
          </h2>
          <p style={{ fontSize: '0.82rem', color: '#475569', marginTop: '5px' }}>
            Live stock, expiry and cold-chain tracking across dry store, cold room and freezer zones.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            className="btn-action primary"
            onClick={() => onNavigate('inventory')}
          >
            <InventoryIcon size={16} color="#ffffff" />
            <span>Open Inventory Master</span>
          </button>
        </div>
      </div>

      {/* ── High-Density KPI Row with Clean Vector SVGs ── */}
      <section className="kpi-row" style={{ margin: 0 }}>
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-title">Active SKU Catalog</span>
            <span className="kpi-icon-pill blue">
              <InventoryIcon size={16} color="#2563eb" />
            </span>
          </div>
          <div className="kpi-val">{stats?.totalProducts ?? products.length}</div>
          <div className="kpi-footer">
            <span className="trend-badge green">✓ 100% Tracked</span>
            <span>Grocery items indexed</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-title">Expiry Alerts</span>
            <span className="kpi-icon-pill red">
              <ClockIcon size={16} color="#dc2626" />
            </span>
          </div>
          <div className="kpi-val">{(stats?.expired || 0) + (stats?.expiringSoon || 0)}</div>
          <div className="kpi-footer">
            <span className={`trend-badge ${stats?.expired ? 'amber' : 'green'}`}>
              {stats?.expired || 0} expired
            </span>
            <span>{stats?.expiringSoon || 0} expiring in {stats?.expiryAlertDays || 7} days</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-title">Low Stock Alerts</span>
            <span className="kpi-icon-pill amber">
              <AlertTriangleIcon size={16} color="#d97706" />
            </span>
          </div>
          <div className="kpi-val">{lowStockItems.length}</div>
          <div className="kpi-footer">
            <span className={`trend-badge ${lowStockItems.length > 0 ? 'amber' : 'green'}`}>
              {lowStockItems.length > 0 ? 'Action Required' : 'All Clear'}
            </span>
            <span>Below safety margin</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-title">Warehouse Asset Valuation</span>
            <span className="kpi-icon-pill indigo">
              <RupeeIcon size={16} color="#7c3aed" />
            </span>
          </div>
          <div className="kpi-val">{formatINR(stats?.totalInventoryValue)}</div>
          <div className="kpi-footer">
            <span className="trend-badge blue">INR (₹)</span>
            <span>Current inventory worth</span>
          </div>
        </div>
      </section>

      {/* ── Mid Section: Category Valuation & Storage Utilization ── */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
        gap: '20px'
      }}>
        {/* Category Capital Allocation */}
        <div className="tile-clean" style={{ padding: '20px 24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
            <div>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 800, color: '#0f172a' }}>
                Category Valuation Breakdown
              </h3>
              <p style={{ fontSize: '0.72rem', color: '#64748b' }}>Stock value by grocery section</p>
            </div>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#2563eb', background: '#eff6ff', padding: '3px 8px', borderRadius: '12px' }}>
              {categories.length} Sections
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
            {categories.map((c) => {
              const pct = Math.min(100, Math.round((c.valuation / totalValuation) * 100));
              return (
                <div key={c.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '5px' }}>
                    <span style={{ fontWeight: 700, color: '#1e293b' }}>{c.name}</span>
                    <span style={{ fontWeight: 700, color: '#0f172a' }}>
                      {formatINR(c.valuation)} <span style={{ color: '#94a3b8', fontSize: '0.72rem' }}>({pct}%)</span>
                    </span>
                  </div>
                  <div style={{ height: '7px', background: '#f1f5f9', borderRadius: '4px', overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.max(5, pct)}%`,
                        background: 'linear-gradient(90deg, #2563eb, #38bdf8)',
                        borderRadius: '4px'
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Storage Zones (dry / chilled / frozen) */}
        <div className="tile-clean" style={{ padding: '20px 24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
            <div>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 800, color: '#0f172a' }}>
                Storage Zones
              </h3>
              <p style={{ fontSize: '0.72rem', color: '#64748b' }}>SKUs and stock value by storage condition</p>
            </div>
            <span className="status-pill green">
              <span className="dot" />
              <span>{stats?.perishable || 0} Perishable SKUs</span>
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '12px' }}>
            {(stats?.storageBreakdown || []).map((z) => {
              const zone = STORAGE_ZONES[z.storage_type] || { label: z.storage_type, area: '', color: '#64748b' };
              return (
                <div
                  key={z.storage_type}
                  style={{
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    padding: '12px',
                    borderTop: `3px solid ${zone.color}`
                  }}
                >
                  <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a' }}>{zone.label}</div>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '3px', lineHeight: 1.3 }}>{zone.area}</div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0f172a', marginTop: '8px' }}>{formatINR(z.valuation)}</div>
                  <div style={{
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    color: zone.color,
                    marginTop: '6px',
                    background: '#ffffff',
                    padding: '2px 7px',
                    borderRadius: '4px',
                    display: 'inline-block',
                    border: '1px solid #e2e8f0'
                  }}>
                    {z.count} SKUs
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Bottom Section: Low Stock Watchlist & Recent Commodities ── */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
        gap: '20px'
      }}>
        {/* Expiry Watchlist */}
        <div className="tile-clean" style={{ padding: '20px 24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <h3 style={{ fontSize: '0.98rem', fontWeight: 800, color: '#0f172a' }}>
              Expiry Watchlist
            </h3>
            <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#64748b' }}>
              Next {stats?.expiryAlertDays || 7} days · {formatINR(stats?.expiredValue)} expired stock
            </span>
          </div>

          {(stats?.expiringList || []).length === 0 ? (
            <div style={{ textAlign: 'center', padding: '36px 10px', color: '#64748b' }}>
              <div style={{ marginBottom: '8px' }}>
                <ShieldCheckIcon size={28} color="#059669" />
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f172a' }}>Nothing expiring soon</div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {stats.expiringList.map((item) => {
                const expired = item.days_to_expiry < 0;
                return (
                  <div
                    key={`${item.batch_id}-${item.location_code}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '9px 12px',
                      background: expired ? '#fef2f2' : '#fffdf7',
                      border: `1px solid ${expired ? '#fecaca' : '#fde68a'}`,
                      borderRadius: '6px'
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.82rem', color: '#0f172a' }}>{item.name}</div>
                      <div style={{ fontSize: '0.7rem', color: '#64748b', fontFamily: 'JetBrains Mono, monospace' }}>
                        {item.batch_no || item.sku} · {item.quantity} {item.unit}
                      </div>
                    </div>
                    <span style={{
                      padding: '2px 8px',
                      borderRadius: '12px',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      background: expired ? '#fee2e2' : '#fef3c7',
                      color: expired ? '#b91c1c' : '#92400e'
                    }}>
                      {expired ? 'Expired' : item.days_to_expiry === 0 ? 'Today' : `${item.days_to_expiry}d left`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Low Stock Watchlist */}
        <div className="tile-clean" style={{ padding: '20px 24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <h3 style={{ fontSize: '0.98rem', fontWeight: 800, color: '#0f172a' }}>
              Reorder & Safety Stock Watchlist
            </h3>
            <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#64748b' }}>
              {lowStockItems.length} items flagged
            </span>
          </div>

          {lowStockItems.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '36px 10px', color: '#64748b' }}>
              <div style={{ marginBottom: '8px' }}>
                <ShieldCheckIcon size={28} color="#059669" />
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f172a' }}>All SKUs Above Safety Threshold</div>
              <div style={{ fontSize: '0.74rem', marginTop: '2px', color: '#64748b' }}>No replenishment required at this time.</div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {lowStockItems.map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '9px 12px',
                    background: '#fffdf7',
                    border: '1px solid #fde68a',
                    borderRadius: '6px'
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.82rem', color: '#0f172a' }}>
                      {item.name}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: '#92400e', fontFamily: 'JetBrains Mono, monospace' }}>
                      {item.sku} • {item.location}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className="badge-amber" style={{ padding: '2px 8px', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 700 }}>
                      {item.quantity} / Min: {item.min_stock_level}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Commodity Inventory Additions */}
        <div className="tile-clean" style={{ padding: '20px 24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <h3 style={{ fontSize: '0.98rem', fontWeight: 800, color: '#0f172a' }}>
              Recently Updated Items
            </h3>
            <button
              onClick={() => onNavigate('inventory')}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#2563eb',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              View Full Inventory →
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {recentItems.map((p) => (
              <div
                key={p.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '9px 12px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '6px'
                }}
              >
                <div>
                  <span style={{
                    fontFamily: 'JetBrains Mono, monospace',
                    fontSize: '0.7rem',
                    color: '#2563eb',
                    fontWeight: 700,
                    marginRight: '8px'
                  }}>
                    {p.sku}
                  </span>
                  <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#1e293b' }}>
                    {p.name}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0f172a' }}>
                    {formatINR(p.price)}
                  </span>
                  <span className="wh-location-tag" style={{ fontSize: '0.68rem' }}>
                    <LocationPinIcon size={12} color="#64748b" />
                    <span>{p.location}</span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
