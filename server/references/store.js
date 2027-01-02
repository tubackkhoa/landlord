// The reference form that a tenant fills in after their application (kv tenant_state:<tenant id>.references). The agent reads it,
// checks it outside this site, and passes it or sends it back. Only the tenant's agency can open the files that belong to it.
import { repo } from '../core/db.js';
import { fail } from '../core/http.js';
import { tenantState } from '../tenancies/lifecycle.js';

export const referencesOf = id => tenantState(id).references || {};
export const save = (id, references) => repo.kvSet(`tenant_state:${id}`, { ...tenantState(id), references });
export const text = (v, label, { required = true, max = 200 } = {}) => {
  if (v != null && typeof v !== 'string' && typeof v !== 'number') fail(400, `${label} is not valid`);
  const s = String(v ?? '').trim();
  if (required && !s) fail(400, `${label} is required`);
  return s.length > max ? fail(400, `${label} is too long`) : s;
};

// What stays when a form is sent back or sent again
export const keepable = x => ({ checks: x.checks, feed: x.feed, referees: x.referees });
export const addFeed = (id, by, words) => {
  const x = referencesOf(id);
  save(id, { ...x, feed: [...(x.feed || []), { at: new Date().toISOString(), by, text: words }] });
};

// What the agent checks, and the result of each check
export const SECTIONS = {
    id: 'ID check',
    credit: 'Credit check',
    residential: 'Residential check',
    income: 'Income check',
  },
  RESULTS = ['passed', 'attention', 'failed'];
export const people = t => t.detail?.tenants || [];
