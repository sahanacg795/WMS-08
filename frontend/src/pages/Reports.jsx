import React, { useEffect, useState } from 'react';
import API from '../api/axios';
import { can } from '../permissions';

// E4: alerts (every role), reports, audit trail and requirement traceability
// (Manager/Admin). All data is read-only here.
const SEV = { CRITICAL: 'red', WARNING: 'amber', INFO: 'green' };
const ts = (v) => (v ? String(v).slice(0, 19).replace('T', ' ') : '-');
const Stat = ({ label, value }) => (
  <div className="logistics-table-container" style={{ padding: '14px 16px', minWidth: '150px', flex: 1 }}>
    <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>{label}</div>
    <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>{value ?? '-'}</div>
  </div>
);
const Table = ({ head, rows, empty = 'Nothing to show' }) => (
  <section className="logistics-table-container"><div className="table-scroll"><table className="logistics-table">
    <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.length ? rows : <tr><td colSpan={head.length} style={{ textAlign: 'center', padding: '30px', color: '#64748b' }}>{empty}</td></tr>}</tbody>
  </table></div></section>
);

export default function Reports({ currentUser }) {
  const manager = can(currentUser, 'reports.read');
  const tabs = manager ? ['Alerts', 'Stock movement', 'Orders', 'Bin utilisation', 'Audit trail', 'Traceability'] : ['Alerts'];
  const [tab, setTab] = useState('Alerts');
  const [loaded, setLoaded] = useState({ tab: null, data: null });
  const [summary, setSummary] = useState(null);
  const [alertStatus, setAlertStatus] = useState('OPEN');
  const [corr, setCorr] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { if (manager) API.get('/reports/summary').then((r) => setSummary(r.data)).catch(() => {}); }, [manager]);

  useEffect(() => {
    setLoaded({ tab: null, data: null }); setError('');
    const url = {
      Alerts: `/reports/alerts${alertStatus ? `?status=${alertStatus}` : ''}`,
      'Stock movement': '/reports/stock-movement',
      Orders: '/reports/order-history',
      'Bin utilisation': '/reports/bin-utilisation',
      'Audit trail': `/reports/audit?limit=200${corr ? `&correlation_id=${encodeURIComponent(corr)}` : ''}`,
      Traceability: '/reports/traceability',
    }[tab];
    API.get(url).then((r) => setLoaded({ tab, data: r.data })).catch((e) => setError(e.response?.data?.error || 'Could not load report'));
  }, [tab, alertStatus, corr]);

  // data is only used once it belongs to the tab being shown (avoids rendering
  // one report's rows with another report's layout while the next one loads)
  const data = loaded.tab === tab ? loaded.data : null;
  const body = () => {
    if (!data) return <div style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>Loading...</div>;
    switch (tab) {
      case 'Alerts':
        return <Table head={['#', 'Type', 'Severity', 'Message', 'Product', 'Batch', 'Status', 'Raised', 'Resolved']} empty="No alerts"
          rows={data.map((a) => (
            <tr key={a.alert_id}><td className="font-mono">{a.alert_id}</td><td><span className="cat-pill">{a.alert_type.replace('_', ' ')}</span></td>
              <td><span className={`status-pill ${SEV[a.severity]}`}><span className="dot" /><span>{a.severity}</span></span></td>
              <td style={{ fontSize: '0.78rem' }}>{a.message}</td><td>{a.sku || '-'}</td><td className="font-mono" style={{ fontSize: '0.72rem' }}>{a.batch_number || '-'}</td>
              <td>{a.status}</td><td style={{ fontSize: '0.74rem' }}>{ts(a.created_at)}</td><td style={{ fontSize: '0.74rem' }}>{ts(a.resolved_at)}</td></tr>))} />;
      case 'Stock movement':
        return (<>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <Stat label="Entries" value={data.summary.entries} /><Stat label="Units in" value={data.summary.total_in} /><Stat label="Units out" value={data.summary.total_out} /><Stat label="Net" value={data.summary.net} />
          </div>
          <p style={{ fontSize: '0.76rem', color: '#64748b' }}>{data.from} to {data.to} · {data.summary.by_type.map((t) => `${t.type}: ${t.entries} (${t.quantity})`).join(' · ')}</p>
          <Table head={['#', 'Time', 'Type', 'SKU', 'Batch', 'Bin', 'Qty', 'Balance', 'Reference', 'User']}
            rows={data.movements.slice(-200).reverse().map((m) => (
              <tr key={m.ledger_id}><td className="font-mono">{m.ledger_id}</td><td style={{ fontSize: '0.74rem' }}>{ts(m.timestamp)}</td><td>{m.type}</td><td>{m.sku}</td>
                <td className="font-mono" style={{ fontSize: '0.72rem' }}>{m.batch_number || '-'}</td><td>{m.location_code}</td>
                <td className={m.quantity > 0 ? 'qty-pos' : 'qty-neg'}>{m.quantity}</td><td>{m.balance_after}</td><td style={{ fontSize: '0.74rem' }}>{m.reference_type} {m.reference_id || ''}</td><td>{m.user}</td></tr>))} />
        </>);
      case 'Orders':
        return (<>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <Stat label="Orders" value={data.summary.orders} /><Stat label="Requested units" value={data.summary.requested_units} /><Stat label="Fulfilled units" value={data.summary.fulfilled_units} />
            <Stat label="Fill rate" value={data.summary.fill_rate_pct === null ? '-' : `${data.summary.fill_rate_pct}%`} /><Stat label="Backordered" value={data.summary.backordered_units} />
          </div>
          <Table head={['#', 'Customer', 'Priority', 'Status', 'Requested', 'Fulfilled', 'Backordered', 'Returned', 'Created by', 'Created']}
            rows={data.orders.map((o) => (
              <tr key={o.order_id}><td className="font-mono">{o.order_id}</td><td>{o.customer_ref}</td><td>{o.priority}</td><td>{o.status}</td><td>{o.requested_units}</td><td>{o.fulfilled_units}</td>
                <td>{o.backordered_units}</td><td>{o.returned_units}</td><td>{o.created_by}</td><td style={{ fontSize: '0.74rem' }}>{ts(o.created_at)}</td></tr>))} />
        </>);
      case 'Bin utilisation':
        return (<>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <Stat label="Bins" value={data.summary.bins} /><Stat label="≥ 90% full" value={data.summary.full_bins} /><Stat label="Empty" value={data.summary.empty_bins} />
            {data.summary.by_storage.map((s) => <Stat key={s.storage_type} label={`${s.storage_type} use`} value={`${s.utilisation_pct}%`} />)}
          </div>
          <Table head={['Bin', 'Zone', 'Storage', 'Fill / Capacity', 'Utilisation', 'Reserved']}
            rows={data.bins.map((b) => (
              <tr key={b.bin_id}><td><span className="sku-badge">{b.location_code}</span></td><td>{b.zone_name}</td><td>{b.storage_type}</td><td className="font-mono">{b.current_fill} / {b.capacity}</td>
                <td>{b.utilisation_pct}%</td><td>{b.reserved_units}</td></tr>))} />
        </>);
      case 'Audit trail':
        return (<>
          <input className="filter-chip" style={{ maxWidth: '360px' }} placeholder="Filter by correlation id (one request)" value={corr} onChange={(e) => setCorr(e.target.value.trim())} />
          <Table head={['#', 'Time', 'Engine', 'Entity', 'Action', 'User', 'Change', 'Correlation']}
            rows={data.map((a) => (
              <tr key={a.log_id}><td className="font-mono">{a.log_id}</td><td style={{ fontSize: '0.74rem', whiteSpace: 'nowrap' }}>{ts(a.created_at)}</td><td>{a.engine}</td>
                <td>{a.entity_type} {a.entity_id}</td><td><span className="cat-pill">{a.action}</span></td><td>{a.username || '-'}</td>
                <td className="font-mono" style={{ fontSize: '0.68rem', maxWidth: '320px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={JSON.stringify({ old: a.old_value, new: a.new_value })}>
                  {a.old_value ? `${JSON.stringify(a.old_value)} → ` : ''}{JSON.stringify(a.new_value)}</td>
                <td><button className="btn-action outline" style={{ fontSize: '0.66rem', padding: '2px 6px' }} onClick={() => setCorr(a.correlation_id || '')} title={a.correlation_id}>{(a.correlation_id || '-').slice(0, 8)}</button></td></tr>))} />
        </>);
      case 'Traceability':
        return <Table head={['Requirement', 'Description', 'Engine', 'Code', 'Tests', 'Tests with recorded result']}
          rows={data.map((r) => (
            <tr key={r.id}><td className="font-mono" style={{ fontWeight: 700 }}>{r.id}</td><td style={{ fontSize: '0.78rem' }}>{r.requirement}</td><td>{r.engine}</td>
              <td className="font-mono" style={{ fontSize: '0.68rem' }}>{(r.code || []).join(', ')}</td><td style={{ fontSize: '0.72rem' }}>{(r.tests || []).join(', ')}</td>
              <td style={{ fontSize: '0.72rem', color: r.tests_with_recorded_result.length === (r.tests || []).length ? '#047857' : '#c2410c' }}>
                {r.tests_with_recorded_result.length}/{(r.tests || []).length}</td></tr>))} />;
      default: return null;
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>Reports, Alerts & Audit</h2>
          <p style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '2px' }}>
            {summary ? `${summary.ledger_entries} ledger entries · ${summary.orders} orders · ${summary.open_alerts} open alerts · ${summary.audit_entries} audit records (append-only)` : 'Stock, expiry and receiving alerts'}
          </p>
        </div>
        {tab === 'Alerts' && (
          <select className="filter-chip" value={alertStatus} onChange={(e) => setAlertStatus(e.target.value)}>
            <option value="OPEN">Open alerts</option><option value="RESOLVED">Resolved</option><option value="">All</option>
          </select>
        )}
      </div>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {tabs.map((t) => <button key={t} className={`btn-action ${tab === t ? 'primary' : 'outline'}`} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {error && <div className="form-error-pro">{error}</div>}
      {body()}
    </div>
  );
}
