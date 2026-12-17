import React, { useState, useEffect } from 'react';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Inventory from './pages/Inventory';
import Categories from './pages/Categories';
import Login from './pages/Login';
import Bins from './pages/Bins';
import Ledger from './pages/Ledger';
import Orders from './pages/Orders';
import Receiving from './pages/Receiving';
import Reports from './pages/Reports';

export default function App() {
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const stored = localStorage.getItem('wms_user');
      return stored ? JSON.parse(stored) : null;
    } catch (e) {
      return null;
    }
  });

  const [page, setPage] = useState('dashboard');

  const handleLoginSuccess = (user) => {
    setCurrentUser(user);
    localStorage.setItem('wms_user', JSON.stringify(user));
  };

  const handleLogout = () => {
    setCurrentUser(null);
    localStorage.removeItem('wms_user');
    setPage('dashboard');
  };

  // Sessions from before token login (no token) or an expired token -> log in again
  useEffect(() => {
    if (currentUser && !currentUser.token) handleLogout();
    const onExpired = () => handleLogout();
    window.addEventListener('wms:session-expired', onExpired);
    return () => window.removeEventListener('wms:session-expired', onExpired);
  }, [currentUser]);

  if (!currentUser) {
    return <Login onLoginSuccess={handleLoginSuccess} />;
  }

  const renderPage = () => {
    switch (page) {
      case 'dashboard':
        return <Dashboard onNavigate={setPage} />;
      case 'categories':
        return <Categories currentUser={currentUser} />;
      case 'bins':
        return <Bins currentUser={currentUser} />;
      case 'ledger':
        return <Ledger currentUser={currentUser} />;
      case 'receiving':
        return <Receiving currentUser={currentUser} />;
      case 'orders':
        return <Orders currentUser={currentUser} />;
      case 'reports':
        return <Reports currentUser={currentUser} />;
      case 'inventory':
      default:
        return <Inventory currentUser={currentUser} />;
    }
  };

  return (
    <Layout
      activePage={page}
      onNavigate={setPage}
      currentUser={currentUser}
      onLogout={handleLogout}
    >
      {renderPage()}
    </Layout>
  );
}
