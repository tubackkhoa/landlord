// The signed-in tenant's own tenancies, and what they filled in (kv tenant_state:<tenant id>)
import { repo } from '../../core/db.js';
import { fail } from '../../core/http.js';
import { documentsOf } from '../../tenancies/documents.js';
import { tenantState } from '../../tenancies/lifecycle.js';

const captured = () => repo.kvGet('tenant') || {};
export const ep = k => captured()[k];
export const capturedId = () => ep('GET /api/v2/tenant/:n')?.id;

// ---------- state ----------
export const setState = (id, patch) => {
  repo.kvSet(`tenant_state:${id}`, { ...tenantState(id), ...patch });
  return tenantState(id);
}; // undefined removes a key

// marketing, phone and the deletion request belong to the person, so they are kept on all of their tenant ids
export const setAccount = (req, patch) => req.user.tenantIds.forEach(id => setState(id, patch));
export const readState = req => {
  const s = { ...tenantState(req.tid) };
  for (const id of req.user.tenantIds) {
    const o = tenantState(id);
    for (const k of ['marketing', 'phone', 'deleteRequestedAt']) s[k] ??= o[k];
  }
  return s;
};

// Someone can only confirm or sign what they opened here. state.opened = the ids of those files
const newestOf = (t, type) => documentsOf(t).findLast(f => f.type === type);
export const mustHaveOpened = (req, t, ...types) => {
  const seen = tenantState(req.tid).opened || [];
  for (const f of types.map(k => t && newestOf(t, k)).filter(Boolean))
    if (!seen.includes(f.fileId)) fail(409, `Open the document first: ${f.fileName}`);
};

// ---------- the tenant's own records ----------
export const records = req => repo.getMany('tenancies', req.user.tenancyIds);
export const ownRow = (tenancy, ids) => tenancy.detail?.tenants?.find(t => ids.includes(t.id));
export const ownRecord = req => {
  const t = records(req).find(x => ownRow(x, [req.tid])) || fail(404, 'tenancy not found');
  return [t, ownRow(t, [req.tid])];
};

export function savePhone(req, value) {
  for (const tenancy of records(req)) {
    const tenants = tenancy.detail.tenants.map(t =>
      req.user.tenantIds.includes(t.id) ? { ...t, contactDetails: { ...t.contactDetails, phone: value } } : t,
    );
    repo.update('tenancies', tenancy.id, { detail: { ...tenancy.detail, tenants } });
  }
  setAccount(req, { phone: value });
}
