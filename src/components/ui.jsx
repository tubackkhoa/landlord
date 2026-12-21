// Core reusable UI primitives — every page is composed from these.
import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { FaBars } from 'react-icons/fa';

export const Page = ({ title, sub, actions, children, crumb }) => (
  <>
    {crumb && <div className="crumb">{crumb}</div>}
    <div className="page">
      {title && (
        <div className="page-head">
          <div><h1>{title}</h1>{sub && <p className="muted">{sub}</p>}</div>
          {actions}
        </div>
      )}
      {children}
    </div>
  </>
);

// Mobile sidebar drawer shared by every account layout: closes itself on navigation.
export function useDrawer() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  return { open, toggle: () => setOpen(o => !o), close: () => setOpen(false), shell: 'shell' + (open ? ' nav-open' : '') };
}
export const MenuButton = ({ drawer }) => <button className="menu-btn" aria-label="Open menu" aria-expanded={drawer.open} onClick={drawer.toggle}><FaBars /></button>;
export const NavBackdrop = ({ drawer }) => <div className="nav-backdrop" onClick={drawer.close} />;

export const Card = ({ title, children, className = '', extra }) => (
  <section className={'card ' + className}>
    {title && <div className="card-head"><h2>{title}</h2>{extra}</div>}
    {children}
  </section>
);

export const Badge = ({ tone = 'grey', children }) => <span className={'badge ' + tone}>{children}</span>;
export const Button = ({ variant = 'primary', ...p }) => <button className={'btn ' + variant} {...p} />;

// Route-based tabs: [{to, label}] or state tabs: [{key, label}] + value/onChange
export const Tabs = ({ items, value, onChange }) => (
  <div className="tabs">
    {items.map(t => t.to
      ? <NavLink key={t.to} to={t.to} end className={({ isActive }) => 'tab' + (isActive ? ' active' : '')}>{t.label}</NavLink>
      : <button key={t.key} className={'tab' + (value === t.key ? ' active' : '')} onClick={() => onChange(t.key)}>{t.label}</button>)}
  </div>
);

// columns: [{key, title, render?(row), width?}]
export function DataTable({ columns, rows, onRowClick, empty = 'No results', loading }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{columns.map(c => <th key={c.key} style={{ width: c.width }}>{c.title}</th>)}</tr></thead>
        <tbody>
          {loading ? <tr><td colSpan={columns.length} className="empty">Loading…</td></tr>
            : !rows?.length ? <tr><td colSpan={columns.length} className="empty">{empty}</td></tr>
              : rows.map((r, i) => (
                <tr key={r.id ?? i} onClick={onRowClick && (() => onRowClick(r))} className={onRowClick ? 'clickable' : ''}>
                  {columns.map(c => <td key={c.key}>{c.render ? c.render(r) : r[c.key]}</td>)}
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ total, limit, offset, onChange }) {
  if (!total) return null;
  return (
    <div className="pager">
      <span>{offset + 1} - {Math.min(offset + limit, total)} of {total}</span>
      <button className="btn ghost sm" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>‹</button>
      <button className="btn ghost sm" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>›</button>
    </div>
  );
}

// Searchable, paginated list backed by the generic /api/:resource endpoint
import { useApi } from '../lib/api';
export function ResourceTable({ resource, columns, onRowClick, limit = 25, toolbar, params = {} }) {
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const { data, loading } = useApi('/' + resource, { q, limit, offset, ...params });
  return (
    <Card>
      <div className="toolbar">
        {toolbar}
        <input className="input" placeholder="Search..." value={q} onChange={e => { setQ(e.target.value); setOffset(0); }} />
      </div>
      <DataTable columns={columns} rows={data?.results} loading={loading && !data} onRowClick={onRowClick} />
      {data && <Pager total={data.total} limit={limit} offset={offset} onChange={setOffset} />}
    </Card>
  );
}

export const Field = ({ label, children }) => <div className="field"><div className="label">{label}</div><div>{children || <span className="muted">Not provided</span>}</div></div>;

export function Modal({ title, onClose, children }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="card-head"><h2>{title}</h2><button className="btn ghost sm" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

// Simple form generator: fields [{name,label,type?}]
export function Form({ fields, initial = {}, onSubmit, submitLabel = 'Save' }) {
  const [v, setV] = useState(initial);
  return (
    <form className="form" onSubmit={e => { e.preventDefault(); onSubmit(v); }}>
      {fields.map(f => (
        <label key={f.name}><span>{f.label}</span>
          <input className="input" type={f.type || 'text'} required={f.required} value={v[f.name] ?? ''} onChange={e => setV({ ...v, [f.name]: e.target.value })} />
        </label>
      ))}
      <Button type="submit">{submitLabel}</Button>
    </form>
  );
}

export const NotFound = () => (
  <div className="page" style={{ textAlign: 'center', paddingTop: 80 }}>
    <h1>Page not found</h1>
    <p>Sorry, but this page could not be found.</p>
    <a href="#/">Return to homepage?</a>
  </div>
);
