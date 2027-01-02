// The filters above each list: ?f_<name>=value, several values separated by commas (routes.js, GET /api/:resource).
import { repo } from '../core/db.js';
import { today } from '../core/format.js';
import { fail } from '../core/http.js';
import { currentTenancyIds, withPolicyStatus } from '../tenancies/lifecycle.js';

const has = (v, x) => v.split(',').includes(String(x ?? ''));
const yes = (v, x) => (v === 'yes') === !!x;
const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fail(400, 'A date in the filter is not valid'));
const range = (name, get) => ({
  [`${name}From`]: v => {
    const d = day(v);
    return x => (get(x) || '').slice(0, 10) >= d;
  },
  [`${name}To`]: v => {
    const d = day(v);
    return x => {
      const y = (get(x) || '').slice(0, 10);
      return !!y && y <= d;
    };
  },
});
const each = fn => v => x => fn(v, x);

// who added or manages a tenancy; imported ones only have an agent number
const staff = manages => v => {
  const byNumber = Object.fromEntries(repo.all('agents').map(a => [+a.agent_id, a.id]));
  return t => {
    const m = t.detail?.main;
    return has(v, (manages && m?.administrator?.id) || (m?.addedBy ? m.addedBy.id : byNumber[+m?.agentId]));
  };
};

const FILTERS = {
  tenancies: {
    ...range('start', t => t.tenancy.startDate),
    ...range('end', t => t.tenancy.endDate),
    ...range('tenancyEnd', t => t.tenancy.tenancyEndDate),
    renewal: each((v, t) => yes(v, t.tenancy.isRenewal)),
    archived: each((v, t) => yes(v, t.property.archived)),
    type: each((v, t) => has(v, t.tenancy.type)),
    completed: each((v, t) => yes(v, t.tenancy.stage === 6)),
    administrator: staff(true),
    addedBy: staff(false),
  },
  landlords: {
    aml: each((v, l) => has(v, l.aml?.supportsAml ? l.aml.amlCheck?.status || 'not-requested' : 'not-available')),
  },
  properties: {
    status: v => {
      const now = currentTenancyIds();
      return p => has(v, p.archived ? 'archived' : p.currentTenancies?.some(id => now.has(id)) ? 'occupied' : 'vacant');
    },
    serviceLevel: each((v, p) => has(v, p.serviceLevel)),
    country: each((v, p) => has(v, p.address.country)),
  },
  referencing: {
    ...range('moveIn', r => r.moveInDate),
    status: each((v, r) => r.applicants.some(a => has(v, a.outcome))),
  },
  claims: {
    ...range('date', c => c.date),
    status: each((v, c) => has(v, c.status)),
    schedule: each((v, c) => has(v, c.rentSchedule)),
  },
  applications: {
    status: each((v, a) => has(v, a.status)),
    completed: each((v, a) => yes(v, a.applicationIsComplete)),
  },
  certificates: {
    kind: each((v, c) => has(v, c.certificateType)),
    status: v => {
      const now = today(),
        soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
      return c => {
        const d = (c.certificateExpiresAt || '').slice(0, 10);
        return has(v, !d ? 'missing' : d < now ? 'expired' : d < soon ? 'expiring' : 'valid');
      };
    },
  },
  policies: { status: each((v, x) => has(v, withPolicyStatus(x).policyStatus)) },
  terms: { status: each((v, x) => has(v, x.status)) },
  moves: { type: each((v, m) => has(v, m.type)), ...range('date', m => m.moveDate) },
};

export function filterOf(r, query) {
  const tests = Object.entries(query)
    .filter(([, v]) => v !== '')
    .map(([k, v]) =>
      Object.hasOwn(FILTERS[r] || {}, k) && typeof v === 'string' ? FILTERS[r][k](v) : fail(400, `Unknown filter ${k}`),
    );
  return tests.length ? x => tests.every(t => t(x)) : null;
}
