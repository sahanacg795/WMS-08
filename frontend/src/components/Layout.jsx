import React, { useEffect, useState } from 'react';
import API from '../api/axios';
import {
  BrandLogoSvg,
  DashboardIcon,
  InventoryIcon,
  CategoryIcon,
  OrdersIcon,
  AnalyticsIcon,
  LocationPinIcon,
  BinIcon,
  LedgerIcon,
  TransferIcon
} from './Icons';
import { can } from '../permissions';

const navItems = [
  { key: 'dashboard',  Icon: DashboardIcon, label: 'Operations Dashboard', active: true, badge: 'Live' },
  { key: 'inventory',  Icon: InventoryIcon, label: 'Inventory Master',     active: true, countKey: 'products' },
  { key: 'categories', Icon: CategoryIcon,  label: 'Categories',           active: true, countKey: 'categories' },
  { key: 'bins',       Icon: BinIcon,       label: 'Bins & Batches',       active: true, countKey: 'bins' },
  { key: 'ledger',     Icon: LedgerIcon,    label: 'Stock Ledger',         active: true, permission: 'ledger.read' },
  { key: 'receiving',  Icon: TransferIcon,  label: 'Inbound Receiving',    active: true },
  { key: 'orders',     Icon: OrdersIcon,    label: 'Dispatch & Orders',    active: true },
  { key: 'reports',    Icon: AnalyticsIcon, label: 'Reports & Alerts',     active: true, countKey: 'alerts' },
];

const roleColors = {
  ADMIN:     { bg: '#eff6ff', border: '#bfdbfe', text: '#1d4ed8' },
  MANAGER:   { bg: '#ecfdf5', border: '#a7f3d0', text: '#047857' },
  RECEIVING: { bg: '#f5f3ff', border: '#ddd6fe', text: '#6d28d9' },
  WAREHOUSE: { bg: '#fefce8', border: '#fef08a', text: '#854d0e' },
  ORDER:     { bg: '#fdf2f8', border: '#fbcfe8', text: '#be185d' },
  DISPATCH:  { bg: '#fff7ed', border: '#fed7aa', text: '#c2410c' },
};

export default function Layout({ activePage, onNavigate, currentUser, onLogout, children }) {
  const userRole = currentUser?.role || 'WAREHOUSE';
  const roleStyle = roleColors[userRole] || roleColors.WAREHOUSE;
  const initials = currentUser?.fullName
    ? currentUser.fullName.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
    : (currentUser?.username?.slice(0, 2).toUpperCase() || 'OP');

  // Live sidebar counts (refreshed whenever the page changes)
  const [counts, setCounts] = useState({});
  useEffect(() => {
    Promise.all([API.get('/products/stats'), API.get('/categories'), API.get('/bins'), API.get('/reports/alerts?status=OPEN')])
      .then(([stats, cats, bins, alerts]) => setCounts({ products: stats.data.totalProducts, categories: cats.data.length, bins: bins.data.length, alerts: alerts.data.length }))
      .catch(() => {});
  }, [activePage]);

  return (
    <div className="app-container">
      {/* Modern Clean Slate Sidebar */}
      <aside className="app-sidebar">
        <div className="sidebar-header">
          <div className="sidebar-logo">
            <BrandLogoSvg size={24} />
          </div>
          <div className="sidebar-brand-text">
            <h1>HCL WMS</h1>
            <span>Hubballi Grocery Hub</span>
          </div>
        </div>

        <div className="sidebar-section-title">Warehouse Modules</div>

        <nav className="sidebar-nav">
          {navItems.filter((item) => !item.permission || can(currentUser, item.permission)).map((item) => {
            const ItemIcon = item.Icon;
            return (
              <button
                key={item.key}
                className={`nav-link ${activePage === item.key ? 'active' : ''} ${!item.active ? 'disabled' : ''}`}
                onClick={() => item.active && onNavigate(item.key)}
                title={!item.active ? 'Available in subsequent phase' : ''}
              >
                <span className="nav-icon" style={{ display: 'flex', alignItems: 'center' }}>
                  <ItemIcon size={18} color={activePage === item.key ? '#1d4ed8' : '#64748b'} />
                </span>
                <span>{item.label}</span>
                {(item.badge || counts[item.countKey] !== undefined) && (
                  <span className="nav-badge">{item.badge || counts[item.countKey]}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Facility Info Card */}
        <div className="sidebar-hub-card">
          <div className="hub-title">
            <span className="hub-status-dot" />
            <span>Terminal KA-HUB-01</span>
          </div>
          <div className="hub-sub">
            Grocery Distribution, Hubballi
          </div>
        </div>
      </aside>

      {/* Main Canvas with Operational Top Bar */}
      <div className="app-main">
        {/* Top Operational Bar */}
        <header className="top-bar">
          <div className="top-bar-left">
            <div className="terminal-badge">
              <LocationPinIcon size={15} color="#2563eb" />
              <span>Hubballi Grocery Warehouse (WH-01)</span>
            </div>
            <div className="status-pill-system">
              <span className="dot" />
              <span>All Systems Operational</span>
            </div>
          </div>

          <div className="top-bar-right">
            {/* Active User Pill with Role Badge */}
            <div className="operator-tag" style={{ gap: '10px' }}>
              <div className="operator-avatar">{initials}</div>
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0f172a', lineHeight: 1.2 }}>
                  {currentUser?.fullName || currentUser?.username}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{
                    fontSize: '0.64rem',
                    fontWeight: 800,
                    padding: '1px 6px',
                    borderRadius: '4px',
                    background: roleStyle.bg,
                    border: `1px solid ${roleStyle.border}`,
                    color: roleStyle.text
                  }}>
                    {userRole}
                  </span>
                  <span style={{ fontSize: '0.66rem', color: '#64748b' }}>
                    @{currentUser?.username}
                  </span>
                </div>
              </div>
            </div>

            {/* Sign Out Button */}
            <button
              onClick={onLogout}
              title="Sign Out"
              style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                color: '#64748b',
                padding: '6px 10px',
                borderRadius: '6px',
                fontSize: '0.74rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                transition: 'all 120ms ease'
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = '#dc2626'; e.currentTarget.style.borderColor = '#fecaca'; e.currentTarget.style.background = '#fef2f2'; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = '#64748b'; e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.background = '#ffffff'; }}
            >
              <span>Sign Out</span>
              <span>→</span>
            </button>
          </div>
        </header>

        {/* Dynamic Page Content */}
        <main className="main-content">
          {children}
        </main>
      </div>
    </div>
  );
}
