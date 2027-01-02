// Core reusable UI primitives — every page is composed from these.
import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { FaBars } from 'react-icons/fa';
import { site, useApi } from '../lib/api';
import { Filters } from './Filters';

export const Page = ({ title, sub, actions, children, crumb }) => (
  <>
    {crumb && <div className="crumb">{crumb}</div>}
    <div className="page">
      {title && (
        <div className="page-head">
          <div>
            <h1>{title}</h1>
            {sub && <p className="muted">{sub}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </div>
  </>
);

// While a page's data loads, or when it can't be loaded
export const Loading = ({ error, reload }) => (
  <Page>
    {error ? (
      <Card title="This page could not be loaded">
        <p className="error" role="alert">
          {error.message}
        </p>
        {reload && <Button onClick={reload}>Try again</Button>}
      </Card>
    ) : (
      <p>Loading…</p>
    )}
  </Page>
);

// Mobile sidebar drawer shared by every account layout: closes itself on navigation.
export function useDrawer() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  return {
    open,
    toggle: () => setOpen(o => !o),
    close: () => setOpen(false),
    shell: 'shell' + (open ? ' nav-open' : ''),
  };
}

export const MenuButton = ({ drawer }) => (
  <button className="menu-btn" aria-label="Open menu" aria-expanded={drawer.open} onClick={drawer.toggle}>
    <FaBars />
  </button>
);

export const NavBackdrop = ({ drawer }) => <div className="nav-backdrop" onClick={drawer.close} />;

export const Card = ({ title, children, className = '', extra }) => (
  <section className={'card ' + className}>
    {title && (
      <div className="card-head">
        <h2>{title}</h2>
        {extra}
      </div>
    )}
    {children}
  </section>
);

// The agency's logo, or its initial
export const AgencyLogo = ({ initial }) =>
  site.agency.logo && !initial ? (
    <img src={site.agency.logo} alt={site.agency.name} className="avatar logo" />
  ) : (
    <span className="avatar initial" title={site.agency.name}>
      {site.agency.name[0]}
    </span>
  );

export const AuthTop = () => (
  <div className="auth-top">
    <AgencyLogo />
    <b>{site.agency.name}</b>
  </div>
); // above every sign-in form

export const Badge = ({ tone = 'grey', children }) => <span className={'badge ' + tone}>{children}</span>;

export const Button = ({ variant = 'primary', ...p }) => <button className={'btn ' + variant} {...p} />;

// Route-based tabs: [{to, label}] or state tabs: [{key, label}] + value/onChange
export const Tabs = ({ items, value, onChange }) => (
  <div className="tabs">
    {items.map(t =>
      t.to ? (
        <NavLink key={t.to} to={t.to} end className={({ isActive }) => 'tab' + (isActive ? ' active' : '')}>
          {t.label}
        </NavLink>
      ) : (
        <button key={t.key} className={'tab' + (value === t.key ? ' active' : '')} onClick={() => onChange(t.key)}>
          {t.label}
        </button>
      ),
    )}
  </div>
);

// columns: [{key, title, render?(row), width?}]
export function DataTable({ columns, rows, onRowClick, empty = 'No results', loading }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map(c => (
              <th key={c.key} style={{ width: c.width }}>
                {c.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={columns.length} className="empty">
                Loading…
              </td>
            </tr>
          ) : !rows?.length ? (
            <tr>
              <td colSpan={columns.length} className="empty">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((r, i) => (
              <tr
                key={r.id ?? i}
                onClick={onRowClick && (() => onRowClick(r))}
                className={onRowClick ? 'clickable' : ''}
              >
                {columns.map(c => (
                  <td key={c.key}>{c.render ? c.render(r) : r[c.key]}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ total, limit, offset, onChange }) {
  if (!total) return null;
  return (
    <div className="pager">
      <span>
        {offset + 1} - {Math.min(offset + limit, total)} of {total}
      </span>
      <button className="btn ghost sm" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>
        ‹
      </button>
      <button className="btn ghost sm" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>
        ›
      </button>
    </div>
  );
}

// Searchable, paginated list backed by the generic /api/:resource endpoint
export function ResourceTable({
  resource,
  columns,
  onRowClick,
  limit = 25,
  toolbar,
  params = {},
  version = 0,
  filters,
}) {
  // bump version to reload
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0),
    [chosen, setChosen] = useState({});
  const { data, loading, error, reload } = useApi('/' + resource, { q, limit, offset, ...params, ...chosen });
  useEffect(() => {
    if (version) reload();
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (data && offset && offset >= data.total) setOffset(Math.max(0, offset - limit));
  }, [data, offset, limit]); // last row of a page deleted
  return (
    <Card>
      <div className="toolbar">
        {filters && (
          <Filters
            filters={filters}
            value={chosen}
            onChange={x => {
              setChosen(x);
              setOffset(0);
            }}
          />
        )}
        {toolbar}
        <input
          className="input"
          placeholder="Search..."
          value={q}
          onChange={e => {
            setQ(e.target.value);
            setOffset(0);
          }}
        />
      </div>
      <DataTable
        columns={columns}
        rows={data?.results}
        loading={loading && !data}
        empty={error ? error.message : undefined}
        onRowClick={onRowClick}
      />
      {data && <Pager total={data.total} limit={limit} offset={offset} onChange={setOffset} />}
    </Card>
  );
}

export const Field = ({ label, children }) => (
  <div className="field">
    <div className="label">{label}</div>
    <div>{children || <span className="muted">Not provided</span>}</div>
  </div>
);

export function Modal({ title, onClose, children, wide }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className={'modal' + (wide ? ' wide' : '')} onClick={e => e.stopPropagation()}>
        <div className="card-head">
          <h2>{title}</h2>
          <button className="btn ghost sm" onClick={onClose}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Form generator: fields [{name, label, type?, required?, options?: [[value, label]], show?(values)}].
// type: any input type, 'select', 'textarea', 'checkbox', 'checklist' (list of ids) or 'file'. Server errors show above the button.
export function Form({ fields, initial = {}, onSubmit, submitLabel = 'Save' }) {
  const [v, setV] = useState(initial);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async e => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await onSubmit(v);
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="form" onSubmit={submit}>
      {fields
        .filter(f => !f.show || f.show(v))
        .map(f => (
          <FormField key={f.name} f={f} value={v[f.name]} set={x => setV(o => ({ ...o, [f.name]: x }))} />
        ))}
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : submitLabel}
      </Button>
    </form>
  );
}

export function FormField({ f, value, set }) {
  const p = { className: 'input', required: f.required, value: value ?? '', onChange: e => set(e.target.value) };
  if (f.type === 'checkbox')
    return (
      <label className="check">
        <input type="checkbox" checked={!!value} onChange={e => set(e.target.checked)} /> {f.label}
      </label>
    );
  if (f.type === 'checklist') return <CheckList f={f} value={value || []} set={set} />;
  return (
    <label>
      <span>{f.label}</span>
      {f.type === 'select' ? (
        <select {...p}>
          {!f.options?.some(([k]) => k === '') && <option value="">Choose…</option>}
          {(f.options || []).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      ) : f.type === 'textarea' ? (
        <textarea rows={f.rows || 3} {...p} />
      ) : f.type === 'file' ? (
        <input
          className="input"
          type="file"
          accept={f.accept}
          required={f.required}
          onChange={e => set(e.target.files[0])}
        />
      ) : (
        <input
          type={f.type || 'text'}
          step={f.type === 'number' ? 'any' : undefined}
          min={f.type === 'number' ? 0 : undefined}
          {...p}
        />
      )}
    </label>
  );
}

function CheckList({ f, value, set }) {
  const [q, setQ] = useState('');
  const shown = (f.options || [])
    .filter(([k, l]) => value.includes(k) || (q && l.toLowerCase().includes(q.toLowerCase())))
    .slice(0, 30);
  return (
    <div className="checklist">
      <b>{f.label}</b>
      <input className="input" placeholder="Search to add…" value={q} onChange={e => setQ(e.target.value)} />
      {shown.map(([k, l]) => (
        <label key={k} className="check">
          <input
            type="checkbox"
            checked={value.includes(k)}
            onChange={() => set(value.includes(k) ? value.filter(x => x !== k) : [...value, k])}
          />{' '}
          {l}
        </label>
      ))}
      {!shown.length && <span className="muted">{q ? 'No match' : 'None selected'}</span>}
    </div>
  );
}

export const NotFound = () => (
  <div className="page" style={{ textAlign: 'center', paddingTop: 80 }}>
    <h1>Page not found</h1>
    <p>Sorry, but this page could not be found.</p>
    <a href="#/">Return to homepage?</a>
  </div>
);
