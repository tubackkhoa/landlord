import { useCallback, useEffect, useRef, useState } from 'react';
import { TYPES } from '../../shared/tenancy';

export const COMPANY = 'main';

export const base = `/company/${COMPANY}`;

// { kind: 'platform' | 'agency', agency?: { name, subdomain, logo, ownLogo, theme, details } }, loaded once before the first render (main.jsx)
export const site = {};

export const loadSite = async () => Object.assign(site, await api('/context'));

export async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch('/api' + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body && JSON.stringify(body),
  });
  if (r.status === 401 && !/^\/(auth|platform)\//.test(path)) window.dispatchEvent(new Event('signed-out')); // the session ended: session.jsx shows the sign-in page
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
}

// useApi('/landlords', {q, limit}) -> { data, loading, error, reload }
export function useApi(path, params) {
  const qs = params
    ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString()
    : '';
  const [state, set] = useState({ data: null, loading: true, error: null });
  const latest = useRef(0);
  const load = useCallback(() => {
    const n = ++latest.current,
      put = x => n === latest.current && set(x); // a slow old answer never replaces a newer one
    if (!path) return;
    set(s => ({ ...s, loading: true }));
    api(path + qs).then(
      data => put({ data, loading: false, error: null }),
      error => put({ data: null, loading: false, error }),
    );
  }, [path, qs]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

// Shared formatters
export const fmtDate = d => (d ? new Date(d).toLocaleDateString('en-GB') : '-');

export const addr = a =>
  a ? [a.address1 ?? a.line1, a.address2 ?? a.line2, a.city ?? a.line3, a.postcode].filter(Boolean).join(', ') : '';

export const fullAddr = a => [a?.line1, a?.line2, a?.line3, a?.postcode, a?.country].filter(Boolean).join(', ');
export const shortAddr = a => (a ? `${a.address1 ?? a.line1}, ${a.postcode}` : '');

export const TENANCY_TYPES = TYPES;

export const STAGES = {
  1: 'Draft',
  2: 'Sign up',
  3: 'Referencing',
  4: 'Referencing',
  5: 'Final signing',
  6: 'Complete',
  7: 'Final signing',
};

export const UTILITY_STATUS = {
  succeeded: ['Completed', 'green'],
  failed: ['Failed', 'red'],
  'supplier-identified': ['Supplier identified', 'blue'],
  cancelled: ['Cancelled', 'grey'],
  created: ['Created', 'grey'],
  'not-applicable': ['N/A', 'grey'],
  sent: ['In Progress', 'amber'],
};

export const money = (m, pence = true) =>
  m == null
    ? '-'
    : '£' +
      ((typeof m === 'object' ? m.amount : m) / (pence ? 100 : 1)).toLocaleString('en-GB', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

export const SERVICE_LEVEL = {
  MANAGED_AND_RENT_COLLECTION: 'Fully managed',
  LET: 'Let only',
  RENT_COLLECTION: 'Rent collection',
  'managed-and-rent-collection': 'Fully managed',
  let: 'Let only',
  'let-only': 'Let only',
  'rent-collection': 'Rent collection',
  INTRODUCTION: 'Introductory only',
};

export const CERT_TYPES = { 'eicr-certificate': 'EICR', 'epc-certificate': 'EPC', 'gas-certificate': 'Gas safety' };

export const isoDay = (plus = 0) => new Date(Date.now() + plus * 864e5).toISOString().slice(0, 10);

export const certStatus = d => {
  if (!d) return ['Missing', 'red'];
  const day = String(d).slice(0, 10); // valid until the end of that day
  return day < isoDay()
    ? ['Expired', 'red']
    : day < isoDay(30)
      ? ['Expiring soon', 'amber']
      : ['No action required', 'green'];
};

export const POLICY_STATUS = {
  approved: ['Approved', 'green'],
  expired: ['Expired', 'grey'],
  cancelled: ['Cancelled', 'red'],
  requested: ['Requested', 'amber'],
};

export const TITLES = ['Mr', 'Mrs', 'Ms', 'Miss', 'Mx', 'Dr'];

export const isStored = url => String(url || '').startsWith('/api/'); // documents imported from the old system only have a link that no longer opens

export const titleCase = s =>
  (s || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
