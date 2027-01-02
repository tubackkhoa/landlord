// Phase 5: snapshot detail-page tabs + bulk fetch all data behind the extra pages.
// usage: node tools/bulk-more.mjs <crawl4Dir> <outDir>
import fs from 'node:fs';
import { connect } from './cdp.mjs';

const [IN, OUT] = process.argv.slice(2);
const C = '/company/glaBPYGy06';
const seed = JSON.parse(fs.readFileSync(new URL('../data/seed.json', import.meta.url)));
const prev = JSON.parse(fs.readFileSync(IN + '/api.json'));
const b = await connect({ out: OUT });
await b.boot(C + '/agent_home');
const enc = id => b.evalJs(`String(window.routing.encodeId(${+id}))`);

// --- tab snapshots
if (!process.env.SKIP_SNAP) {
  const T = [2800234, seed.tenancies.find(t => t.tenancy.stage === 6).id];
  for (const id of T)
    for (const tab of ['overview', 'details', 'documents', 'rent-reviews', 'goodlord-guarantor', 'logs']) {
      try {
        await b.go(`${C}/tenancy/${await enc(id)}/${tab}`);
        await b.snap(`tenancy ${id} ${tab}`);
      } catch (e) {
        console.log('ERR', e.message);
      }
    }
  for (const id of [582267, 530007])
    for (const tab of ['overview', 'documents', 'applications', 'licence', 'utilities']) {
      try {
        await b.go(`${C}/agent_manage_property/${await enc(id)}/${tab}`);
        await b.snap(`property ${id} ${tab}`);
      } catch (e) {
        console.log('ERR', e.message);
      }
    }
}
await b.go(C + '/agent_home');
await b.go(C + '/tenancies/all');
if (!b.auth.token) throw new Error('no Azure-Bearer captured');

// --- in-page fetch (cookie auth)
const f = (url, body) =>
  b.evalJs(`fetch(${JSON.stringify(url)}, {method:${JSON.stringify(body ? 'POST' : 'GET')}, credentials:'include',
  headers:{'content-type':'application/json','accept':'application/json','Azure-Bearer':${JSON.stringify(b.auth.token)}}, ${body ? 'body:' + JSON.stringify(body) : ''}})
  .then(async r => r.ok ? r.json() : null).catch(() => null)`);
const postBody = (sub, limit = 1000) => {
  const r = prev.find(x => x.url.includes(sub) && x.method === 'POST' && x.postData);
  if (!r) return JSON.stringify({ limit, offset: 0, filter: {} });
  const j = JSON.parse(r.postData);
  j.limit = limit;
  j.offset = 0;
  return JSON.stringify(j);
};
const API = '/api/v2/company/2653';
const out = {};
const lists = {
  properties: [API + '/search/property', postBody('/search/property"')],
  certificates: [API + '/search/property-certificates', postBody('/search/property-certificates')],
  rp_policies: [API + '/rent-protection/policies', postBody('/rent-protection/policies')],
  sanctions: [API + '/sanctions', postBody('/sanctions')],
  referencing_all: [
    API + '/referencing-applications',
    JSON.stringify({ limit: 500, offset: 0, filter: {}, sort: { field: 'move_in_date', direction: 'asc' } }),
  ],
  referencing_accepted: [
    API + '/referencing-applications',
    JSON.stringify({
      limit: 500,
      offset: 0,
      filter: { outcome: 'accepted' },
      sort: { field: 'move_in_date', direction: 'asc' },
    }),
  ],
};

// properties POST body may not have been captured under that key; fall back to any search/property body
if (!prev.some(x => x.url.endsWith('/search/property'))) console.log('no captured search/property body');
else
  lists.properties[1] = (() => {
    const j = JSON.parse(prev.find(x => x.url.endsWith('/search/property')).postData || '{}');
    j.limit = 1000;
    j.offset = 0;
    return JSON.stringify(j);
  })();
for (const [k, [u, body]] of Object.entries(lists)) {
  out[k] = await f(u, body);
  console.log('LIST', k, JSON.stringify(out[k])?.length);
}
for (const [k, u] of Object.entries({
  override_users: API + '/override-users',
  integration: API + '/integration',
  landlord_products: API + '/rent-protection/landlord-products',
  cert_stats_all: API + '/property-certificates/stats/all',
  tl_signup: API + '/agent-home/tenancy-list/sign-up',
  tl_referencing: API + '/agent-home/tenancy-list/referencing',
  tl_final: API + '/agent-home/tenancy-list/final-signing',
  tl_guarantors: API + '/agent-home/tenancy-list/guarantors',
  tl_drafts: API + '/agent-home/tenancy-list/drafts',
  claims: '/api/v1/insurance_claims?company.externalId[]=2653&itemsPerPage=200&page=1',
})) {
  out[k] = await f(u);
  console.log('GET', k, JSON.stringify(out[k])?.length);
}

// --- per-entity details with small concurrency
const pool = async (items, fn, n = 4) => {
  const res = {};
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) {
        const it = items[i++];
        res[it] = await fn(it);
      }
    }),
  );
  return res;
};
const tIds = seed.tenancies.map(t => t.id);
const recent = new Set(tIds.slice(0, 40));
out.tenancy_details = await pool(tIds, async id => {
  const base = `${API}/tenancy/${id}`;
  const [main, tenants, deposit, progress] = await Promise.all([
    f(base),
    f(base + '/tenant'),
    f(`/api/v2/tenancy/${id}/depositinfo`),
    f(base + '/pre-tenancy/progress'),
  ]);
  const extra = recent.has(id)
    ? Object.fromEntries(
        await Promise.all(
          [
            'actions',
            'rent-review',
            'move-in-monies/summary',
            'log',
            'renewal-status',
            'landlord-offer-status',
            'reference',
          ].map(async x => [x, await f(base + '/' + x)]),
        ),
      )
    : {};
  return { main, tenants, deposit, progress, ...extra };
});
console.log('tenancy details', Object.keys(out.tenancy_details).length);
const pIds = [
  ...new Set([...seed.properties.map(p => p.id), ...(out.properties?.results || []).map(p => p.id ?? p.property?.id)]),
].filter(Boolean);
out.property_details = await pool(pIds, async id => {
  const base = `${API}/property/${id}`;
  const [property, landlord, licence, policies] = await Promise.all([
    f(base),
    f(base + '/landlord'),
    f(base + '/licence'),
    f(base + '/rent-protection/policies'),
  ]);
  return { property, landlord, licence, policies };
});
console.log('property details', Object.keys(out.property_details).length);
const s = JSON.stringify(out).replace(/\?X-Amz-[^"]*/g, '');
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(OUT + '/bulk2.json', s);
console.log('DONE bytes', s.length);
await b.close();
process.exit(0);
