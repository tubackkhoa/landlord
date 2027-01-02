// Phase 4: discover deeper pages (detail routes, tabs, dropdown menus) and record their API calls.
// usage: node tools/crawl-more.mjs <outDir>
import fs from 'node:fs';
import { connect } from './cdp.mjs';

const OUT = process.argv[2];
const C = '/company/glaBPYGy06';
const seed = JSON.parse(fs.readFileSync(new URL('../data/seed.json', import.meta.url)));
const b = await connect({ out: OUT });
await b.boot(C + '/agent_home');

// 1) sidebar dropdowns (Properties / Rent protection) -> new hrefs
const menuLinks = await b.evalJs(`(async () => {
  for (const t of ['Properties', 'Rent protection']) {
    const el = [...document.querySelectorAll('nav *, aside *')].find(e => e.children.length <= 2 && e.innerText?.trim() === t);
    (el?.closest('button,[role=button],a,li') || el)?.click(); await new Promise(r => setTimeout(r, 600));
  }
  return [...new Set([...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')))];
})()`);
console.log('MENU LINKS', menuLinks);

// 2) id encoder from the app's own helpers
const enc = await b.evalJs(`(() => {
  for (const k of Object.getOwnPropertyNames(window)) { try { const v = window[k]; if (v && typeof v.encodeId === 'function') return k; } catch {} }
  return null; })()`);
console.log('ENCODER global:', enc);
const E = async id => (enc ? b.evalJs(`String(window[${JSON.stringify(enc)}].encodeId(${+id}))`) : null);

const L = seed.landlords
  .filter(l => l.propertyIds?.length)
  .slice(0, 2)
  .map(l => l.id);
const P = [
  582267,
  ...seed.properties
    .filter(p => p.detail)
    .slice(0, 2)
    .map(p => p.id),
];
const T = [seed.tenancies[0].id, seed.tenancies.find(t => t.tenancy.stage === 6).id];
const TEN = [
  ...new Set(seed.moves.flatMap(m => m.contacts.filter(c => c.type === 'tenant').map(c => c.tenantId))),
].slice(0, 2);
const e = {};
for (const id of [...L, ...P, ...T, ...TEN]) e[id] = await E(id);
console.log('ENCODED', e);
fs.writeFileSync(OUT + '/encoded.json', JSON.stringify(e));

const routes = [
  ...menuLinks.filter(h => h?.startsWith('/') && h !== '/'),
  ...['agents', 'integrations', 'export-data'].map(t => `${C}/agent-manage-company/${t}`),
  ...['accepted', 'sanctions', 'vouch-reports'].map(t => `${C}/standalone-referencing/applications/${t}`),
  `${C}/property-certificates`,
  `${C}/property-services`,
  `${C}/landlord-rent-statements/current`,
  `${C}/property-account-statements/search`,
  `${C}/executive-search/all/Maltby`,
  `${C}/landlord-hub`,
  ...L.map(id => `${C}/landlord/${e[id]}`),
  ...T.flatMap(id => [`${C}/tenancy/${e[id]}`, `${C}/tenancy/${e[id]}/logs`]),
  ...TEN.map(id => `${C}/tenant/${e[id]}`),
  ...P.flatMap(id => [`${C}/property/${e[id]}`, `${C}/agent_manage_property/${e[id]}`]),
].filter((x, i, a) => x && !x.includes('null') && a.indexOf(x) === i);

const seen = new Set();
const patCount = {};
const pat = u => u.split('?')[0].replace(/\/[A-Za-z0-9]{10}(?=\/|$)/g, '/:id');
const NAV =
  /\/(agent_home|landlords|tenancies\/all|prequal-applications|utility-management|standalone-referencing\/applications\/open|terms-of-business|rent-ad|agent-manage-company\/company-details)$/;
const queue = [...routes];

// click every tab-like control on the current page; snapshot each distinct state
const clickTabs = async baseLabel => {
  const tabs =
    await b.evalJs(`[...document.querySelectorAll('[role=tab], .ant-tabs-tab, nav[aria-label] button, [class*=Tab] button, [class*=tab] button')]
    .filter(e => e.offsetParent && e.innerText.trim() && e.innerText.length < 40 && !/delete|remove|cancel|archive|send|submit|save|resend|chase/i.test(e.innerText)).map(e => e.innerText.trim())`);
  const uniq = [...new Set(tabs)].slice(0, 10);
  for (const t of uniq) {
    const before = await b.href();
    const ok = await b.evalJs(
      `(() => { const el = [...document.querySelectorAll('[role=tab], .ant-tabs-tab, nav[aria-label] button, [class*=Tab] button, [class*=tab] button')].find(e => e.offsetParent && e.innerText.trim() === ${JSON.stringify(t)}); if (!el) return false; el.click(); return true; })()`,
    );
    if (!ok) continue;
    await b.idle(2500);
    const after = await b.href();
    const key = after + '#tab:' + t;
    if (seen.has(key)) continue;
    seen.add(key);
    const rec = await b.snap(`${baseLabel} [tab ${t}]`);
    for (const l of rec.links) if (l?.startsWith('/company/') && !NAV.test(l)) queue.push(l);
    if (after !== before) {
      await b.go(before.split('#')[1]);
    }
  }
};

let budget = +(process.env.MAX || 90);
while (queue.length && budget-- > 0) {
  const r = queue.shift();
  if (seen.has(r) || /logout|delete|remove|cancel|sign$|edit$|create|add/i.test(r)) continue;
  const p = pat(r);
  patCount[p] = (patCount[p] || 0) + 1;
  if (patCount[p] > 2) continue;
  seen.add(r);
  try {
    await b.go(r);
    const rec = await b.snap(r);
    for (const l of rec.links) if (l?.startsWith('/company/') && !NAV.test(l) && !seen.has(l)) queue.push(l);
    await clickTabs(r);
  } catch (err) {
    console.log('ERR', r, err.message);
  }
}
await b.close();
console.log('DONE pages', b.pages.length, 'api', b.api.length);
process.exit(0);
