import React, { useState } from 'react';
import API from '../api/axios';
import { BrandLogoSvg, ShieldCheckIcon, CheckIcon, AlertTriangleIcon } from '../components/Icons';

// Demo accounts for the six Sprint 1 roles (seed: <username> / <username>123)
const DEMO_ACCOUNTS = [
  { username: 'admin',     password: 'admin123',     role: 'ADMIN',     label: 'Admin',           desc: 'Users and settings' },
  { username: 'manager',   password: 'manager123',   role: 'MANAGER',   label: 'Manager',         desc: 'All operations and reports' },
  { username: 'receiving', password: 'receiving123', role: 'RECEIVING', label: 'Receiving Staff', desc: 'Goods-in, batches, stock-in' },
  { username: 'warehouse', password: 'warehouse123', role: 'WAREHOUSE', label: 'Warehouse Staff', desc: 'Bins, adjustments, transfers' },
  { username: 'order',     password: 'order123',     role: 'ORDER',     label: 'Order Staff',     desc: 'Customer orders, returns' },
  { username: 'dispatch',  password: 'dispatch123',  role: 'DISPATCH',  label: 'Dispatch Staff',  desc: 'Pick, pack and stock-out' },
];

const ROLE_OPTIONS = ['ADMIN', 'MANAGER', 'RECEIVING', 'WAREHOUSE', 'ORDER', 'DISPATCH'];

// Distinguish "server down / unreachable" from "wrong password"
const describeLoginError = (err, fallback) => {
  if (!err.response) return 'Cannot reach the WMS server on port 4000. Is the backend running (npm start)?';
  if (err.response.status >= 500 && !err.response.data?.error) {
    return 'WMS server error. Check the terminal running npm start for details.';
  }
  return err.response.data?.error || fallback;
};

export default function Login({ onLoginSuccess }) {
  const [view, setView] = useState('login'); // 'login' | 'reset'

  // Login form state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  // Reset Credentials state
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [adminUser, setAdminUser] = useState('');
  const [adminPass, setAdminPass] = useState('');
  const [resetUsername, setResetUsername] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetRole, setResetRole] = useState('');
  const [resetMsg, setResetMsg] = useState({ text: '', type: '' });
  const [resetLoading, setResetLoading] = useState(false);

  const handleLoginSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setLoginError('Please enter both username/email and password.');
      return;
    }
    setLoginLoading(true);
    setLoginError('');
    try {
      const res = await API.post('/auth/login', { username, password });
      onLoginSuccess(res.data);
    } catch (err) {
      setLoginError(describeLoginError(err, 'Invalid credentials. Please verify your login details.'));
    } finally {
      setLoginLoading(false);
    }
  };

  const quickLogin = async (acc) => {
    setUsername(acc.username);
    setPassword(acc.password);
    setLoginLoading(true);
    setLoginError('');
    try {
      const res = await API.post('/auth/login', { username: acc.username, password: acc.password });
      onLoginSuccess(res.data);
    } catch (err) {
      setLoginError(describeLoginError(err, 'Login failed'));
    } finally {
      setLoginLoading(false);
    }
  };

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    if (!resetIdentifier.trim()) {
      setResetMsg({ text: 'Please specify the current username or email.', type: 'error' });
      return;
    }
    if (!resetPassword.trim() && !resetUsername.trim() && !resetRole) {
      setResetMsg({ text: 'Provide a new password, username or role to update.', type: 'error' });
      return;
    }
    if (!adminUser.trim() || !adminPass) {
      setResetMsg({ text: 'An admin must authorise this change: enter the admin username and password.', type: 'error' });
      return;
    }

    setResetLoading(true);
    setResetMsg({ text: '', type: '' });

    try {
      // E2 only lets an ADMIN change credentials: sign in as the admin first
      const admin = await API.post('/auth/login', { username: adminUser, password: adminPass });
      if (admin.data.role !== 'ADMIN') {
        throw { response: { data: { error: 'Only an ADMIN account can authorise credential changes.' } } };
      }
      const res = await API.post('/auth/reset', {
        identifier: resetIdentifier,
        newUsername: resetUsername || undefined,
        newPassword: resetPassword || undefined,
        newRole: resetRole || undefined,
      }, { headers: { Authorization: `Bearer ${admin.data.token}` } });
      setAdminPass('');

      setResetMsg({
        text: `Account updated! New login: "${res.data.user.username}" with role [${res.data.user.role}].`,
        type: 'success',
      });

      // Auto-populate login form with new credentials
      setUsername(res.data.user.username);
      if (resetPassword) setPassword(resetPassword);
      setTimeout(() => {
        setView('login');
      }, 1600);
    } catch (err) {
      setResetMsg({
        text: err.response?.data?.error || 'Failed to update credentials.',
        type: 'error',
      });
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'linear-gradient(135deg, #f8fafc 0%, #eef2f6 100%)',
      padding: '24px',
      fontFamily: "'Plus Jakarta Sans', sans-serif"
    }}>
      <div style={{
        width: '100%',
        maxWidth: '440px',
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: '16px',
        boxShadow: '0 10px 30px -5px rgba(15, 23, 42, 0.08), 0 4px 6px -2px rgba(15, 23, 42, 0.03)',
        overflow: 'hidden'
      }}>
        {/* Brand Header */}
        <div style={{
          padding: '28px 28px 20px',
          textAlign: 'center',
          borderBottom: '1px solid #f1f5f9'
        }}>
          <div style={{
            width: '48px',
            height: '48px',
            background: 'linear-gradient(135deg, #eff6ff, #dbeafe)',
            border: '1px solid #bfdbfe',
            borderRadius: '12px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '12px',
            boxShadow: '0 2px 8px rgba(37, 99, 235, 0.15)'
          }}>
            <BrandLogoSvg size={30} />
          </div>

          <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', letterSpacing: '-0.02em', margin: 0 }}>
            Hubballi Grocery Warehouse
          </h2>
          <p style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '4px' }}>
            Grocery Warehouse Management System · Facility WH-01
          </p>
        </div>

        {/* View Toggle Tabs */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          borderBottom: '1px solid #e2e8f0',
          background: '#f8fafc'
        }}>
          <button
            onClick={() => { setView('login'); setLoginError(''); }}
            style={{
              padding: '12px',
              fontSize: '0.82rem',
              fontWeight: 700,
              background: view === 'login' ? '#ffffff' : 'transparent',
              color: view === 'login' ? '#2563eb' : '#64748b',
              border: 'none',
              borderBottom: view === 'login' ? '2px solid #2563eb' : '2px solid transparent',
              cursor: 'pointer',
              transition: 'all 120ms ease'
            }}
          >
            Operator Sign In
          </button>
          <button
            onClick={() => { setView('reset'); setResetMsg({ text: '', type: '' }); }}
            style={{
              padding: '12px',
              fontSize: '0.82rem',
              fontWeight: 700,
              background: view === 'reset' ? '#ffffff' : 'transparent',
              color: view === 'reset' ? '#2563eb' : '#64748b',
              border: 'none',
              borderBottom: view === 'reset' ? '2px solid #2563eb' : '2px solid transparent',
              cursor: 'pointer',
              transition: 'all 120ms ease'
            }}
          >
            Reset Credentials
          </button>
        </div>

        {/* View 1: Operator Sign In */}
        {view === 'login' && (
          <div style={{ padding: '24px 28px' }}>
            {loginError && (
              <div style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#dc2626',
                padding: '9px 12px',
                borderRadius: '6px',
                fontSize: '0.78rem',
                fontWeight: 600,
                marginBottom: '16px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}>
                <AlertTriangleIcon size={14} color="#dc2626" />
                <span>{loginError}</span>
              </div>
            )}

            <form onSubmit={handleLoginSubmit}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#334155', textTransform: 'uppercase', marginBottom: '5px' }}>
                  Operator Username or Email
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. admin or manager"
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '6px',
                    border: '1.5px solid #cbd5e1',
                    fontSize: '0.85rem',
                    color: '#0f172a',
                    outline: 'none',
                    transition: 'border 120ms ease'
                  }}
                />
              </div>

              <div style={{ marginBottom: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#334155', textTransform: 'uppercase' }}>
                    Access Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{ background: 'none', border: 'none', color: '#2563eb', fontSize: '0.72rem', cursor: 'pointer', fontWeight: 600 }}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password..."
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '6px',
                    border: '1.5px solid #cbd5e1',
                    fontSize: '0.85rem',
                    color: '#0f172a',
                    outline: 'none'
                  }}
                />
              </div>

              <button
                type="submit"
                disabled={loginLoading}
                className="btn-action primary"
                style={{ width: '100%', padding: '11px', justifyContent: 'center', fontSize: '0.88rem' }}
              >
                {loginLoading ? 'Authenticating...' : 'Sign In to Terminal'}
              </button>
            </form>

            {/* Quick 1-Click Demo Logins */}
            <div style={{ marginTop: '22px', paddingTop: '18px', borderTop: '1px solid #f1f5f9' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '10px', textAlign: 'center' }}>
                Quick 1-Click Role Login
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.role}
                    type="button"
                    onClick={() => quickLogin(acc)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      transition: 'all 120ms ease',
                      textAlign: 'left'
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#2563eb'; e.currentTarget.style.background = '#eff6ff'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.background = '#f8fafc'; }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{
                        width: '24px', height: '24px', borderRadius: '6px', background: '#eff6ff', color: '#1d4ed8',
                        fontSize: '0.66rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center'
                      }}>{acc.label.slice(0, 2).toUpperCase()}</span>
                      <div>
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0f172a' }}>{acc.label}</span>
                        <span style={{ fontSize: '0.68rem', color: '#64748b', marginLeft: '6px' }}>({acc.username} / {acc.password})</span>
                      </div>
                    </div>
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#2563eb' }}>
                      Login →
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* View 2: Reset Username, Password & Role */}
        {view === 'reset' && (
          <div style={{ padding: '24px 28px' }}>
            <div style={{ marginBottom: '16px' }}>
              <h3 style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0f172a' }}>
                Reset Operator Credentials
              </h3>
              <p style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '2px' }}>
                Admin-authorised: change an account's password, role or username.
              </p>
            </div>

            {resetMsg.text && (
              <div style={{
                background: resetMsg.type === 'success' ? '#ecfdf5' : '#fef2f2',
                border: `1px solid ${resetMsg.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
                color: resetMsg.type === 'success' ? '#047857' : '#dc2626',
                padding: '9px 12px',
                borderRadius: '6px',
                fontSize: '0.76rem',
                fontWeight: 600,
                marginBottom: '14px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}>
                {resetMsg.type === 'success'
                  ? <CheckIcon size={14} color="#047857" />
                  : <AlertTriangleIcon size={14} color="#dc2626" />}
                <span>{resetMsg.text}</span>
              </div>
            )}

            <form onSubmit={handleResetSubmit}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '12px', padding: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.66rem', fontWeight: 700, color: '#334155', textTransform: 'uppercase', marginBottom: '4px' }}>Admin username *</label>
                  <input type="text" value={adminUser} onChange={(e) => setAdminUser(e.target.value)} placeholder="admin"
                    style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1.5px solid #cbd5e1', fontSize: '0.8rem' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.66rem', fontWeight: 700, color: '#334155', textTransform: 'uppercase', marginBottom: '4px' }}>Admin password *</label>
                  <input type="password" value={adminPass} onChange={(e) => setAdminPass(e.target.value)}
                    style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1.5px solid #cbd5e1', fontSize: '0.8rem' }} />
                </div>
              </div>
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, color: '#334155', textTransform: 'uppercase', marginBottom: '4px' }}>
                  Target Account (Current Username or Email) *
                </label>
                <input
                  type="text"
                  value={resetIdentifier}
                  onChange={(e) => setResetIdentifier(e.target.value)}
                  placeholder="e.g. dispatch or order@hubballiwms.in"
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    border: '1.5px solid #cbd5e1',
                    fontSize: '0.84rem'
                  }}
                />
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, color: '#334155', textTransform: 'uppercase', marginBottom: '4px' }}>
                  New Username (optional)
                </label>
                <input
                  type="text"
                  value={resetUsername}
                  onChange={(e) => setResetUsername(e.target.value)}
                  placeholder="Leave blank to keep unchanged"
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    border: '1.5px solid #cbd5e1',
                    fontSize: '0.84rem'
                  }}
                />
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, color: '#334155', textTransform: 'uppercase', marginBottom: '4px' }}>
                  New Role Assignment
                </label>
                <select
                  value={resetRole}
                  onChange={(e) => setResetRole(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    border: '1.5px solid #cbd5e1',
                    fontSize: '0.84rem',
                    background: '#ffffff',
                    cursor: 'pointer'
                  }}
                >
                  <option value="">Keep current role</option>
                  {ROLE_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>

              <div style={{ marginBottom: '18px' }}>
                <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, color: '#334155', textTransform: 'uppercase', marginBottom: '4px' }}>
                  New Password (optional, min 6 characters)
                </label>
                <input
                  type="password"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="Enter new password (e.g. mynewpass123)"
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    border: '1.5px solid #cbd5e1',
                    fontSize: '0.84rem'
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setView('login')}
                  className="btn-action outline"
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetLoading}
                  className="btn-action primary"
                  style={{ flex: 2, justifyContent: 'center' }}
                >
                  {resetLoading ? 'Updating...' : 'Save & Reset'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
