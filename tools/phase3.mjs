import fs from 'fs';
import WebSocket from 'ws';
import path from 'path';

const OUT = process.argv[2];
const ORIGIN = 'https://oliversuites.goodlord.co';
const BASE = ORIGIN + '/#/company/glaBPYGy06/';
const port = fs
  .readFileSync(process.env.HOME + '/Library/Application Support/Google/Chrome/DevToolsActivePort', 'utf8')
  .split('\n');
const ws = new WebSocket(`ws://127.0.0.1:${port[0]}${port[1]}`, { perMessageDeflate: false });
fs.mkdirSync(path.join(OUT, 'p3'), { recursive: true });
let id = 0;
const pending = new Map();
const listeners = [];
const send = (method, params = {}, sessionId) =>
  new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
ws.on('message', d => {
  const m = JSON.parse(d);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    m.error ? p.rej(m.error) : p.res(m.result);
  } else listeners.forEach(l => l(m));
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const reqs = new Map();
const api = [];
let currentPage = '';
listeners.push(async m => {
  if (m.method === 'Network.requestWillBeSent') {
    const r = m.params;
    if (!['XHR', 'Fetch'].includes(r.type) || !r.request.url.includes('goodlord.co/api')) return;
    reqs.set(r.requestId, {
      url: r.request.url,
      method: r.request.method,
      postData: r.request.postData,
      headers: r.request.headers,
      page: currentPage,
    });
  }
  if (m.method === 'Network.responseReceived' && reqs.has(m.params.requestId))
    reqs.get(m.params.requestId).status = m.params.response.status;
  if (m.method === 'Network.loadingFinished' && reqs.has(m.params.requestId)) {
    const r = reqs.get(m.params.requestId);
    reqs.delete(m.params.requestId);
    try {
      const b = await send('Network.getResponseBody', { requestId: m.params.requestId }, m.sessionId);
      r.body = b.base64Encoded ? null : b.body;
    } catch {
      r.body = null;
    }
    api.push(r);
    console.log('API', r.method, r.status, r.url.slice(0, 150));
  }
});
await new Promise(r => ws.on('open', r));
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
await send('Network.enable', { maxResourceBufferSize: 50e6, maxTotalBufferSize: 200e6 }, s);
await send('Page.enable', {}, s);
await send('Runtime.enable', {}, s);
const evalJs = async expr =>
  (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, s)).result.value;
const idle = async (ms = 3000) => {
  await sleep(ms);
  for (let i = 0; i < 14 && reqs.size; i++) await sleep(500);
};
const pages = [];
let n = 0;
const save = () => {
  fs.writeFileSync(path.join(OUT, 'p3pages.json'), JSON.stringify(pages, null, 1));
  fs.writeFileSync(path.join(OUT, 'p3api.json'), JSON.stringify(api, null, 1));
};
const snap = async label => {
  const info =
    await evalJs(`({href:location.href,title:document.title,text:document.body.innerText.slice(0,20000),html:document.body.outerHTML,
    links:[...new Set([...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href')))]})`);
  const k = 'p' + String(n++).padStart(3, '0');
  fs.writeFileSync(path.join(OUT, 'p3', k + '.html'), info.html);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 60 }, s);
  fs.writeFileSync(path.join(OUT, 'p3', k + '.jpg'), Buffer.from(shot.data, 'base64'));
  pages.push({ k, label, href: info.href, title: info.title, text: info.text, links: info.links });
  console.log('=== SNAP', k, label, info.href);
  save();
  return info;
};
const boot = async () => {
  await send('Page.navigate', { url: BASE + 'agent_home' }, s);
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    const ok = await evalJs(`location.href.includes('/#/company/') && document.body.innerText.includes('Hello')`);
    if (ok) {
      console.log('BOOT ok after', i);
      await idle(2000);
      return;
    }
  }
  throw new Error('boot failed: ' + (await evalJs('location.href')));
};
await boot();
const go = async (url, label) => {
  currentPage = url;
  const hash = url.slice(url.indexOf('#'));
  await evalJs(`location.hash = ${JSON.stringify(hash)}`);
  await idle(3500);
  const href = await evalJs('location.href');
  if (!href.includes('oliversuites.goodlord.co/#/')) {
    console.log('LOST SESSION at', href);
    await boot();
    await evalJs(`location.hash = ${JSON.stringify(hash)}`);
    await idle(3500);
  }
  return snap(label);
};
const NAV =
  /\/(agent_home|landlords|tenancies\/all|prequal-applications|utility-management|standalone-referencing\/applications\/open|terms-of-business|rent-ad|agent-manage-company\/company-details)$/;
const visited = new Set();
const crawlTabs = async (info, depth = 0) => {
  const tabs = info.links.filter(
    h => h && h.startsWith('/') && !/logout|delete|remove|cancel/i.test(h) && h !== '/settings' && !NAV.test(h),
  );
  for (const t of tabs.slice(0, 20)) {
    if (visited.has(t)) continue;
    visited.add(t);
    const i2 = await go(ORIGIN + '/#' + t, 'tab ' + t);
    if (depth < 1) await crawlTabs(i2, depth + 1);
  }
};

// 1) action menus on landlords + tenancies
for (const lp of ['landlords', 'tenancies/all']) {
  for (const row of [0, 1, 2]) {
    await go(BASE + lp, 'list ' + lp);
    const items = await evalJs(`(async () => {
      const b = document.querySelectorAll('button[data-test-id$="action-items-button"]')[${row}]; if (!b) return null;
      b.click(); await new Promise(r=>setTimeout(r,800));
      return [...document.querySelectorAll('.ant-dropdown:not(.ant-dropdown-hidden) li, [role=menuitem]')].map(e=>e.innerText.trim());
    })()`);
    console.log('MENU', lp, row, JSON.stringify(items));
    if (!items) continue;
    const pick = items.findIndex(t => /^(view|manage|open|see)/i.test(t));
    if (pick < 0) continue;
    await evalJs(
      `[...document.querySelectorAll('.ant-dropdown:not(.ant-dropdown-hidden) li, [role=menuitem]')][${pick}].click()`,
    );
    await idle(5000);
    const d = await snap(`detail ${lp} via "${items[pick]}"`);
    await crawlTabs(d);
  }
}

// 2) tabs of previously discovered detail routes
for (const u of [
  'property/ZPyrbv94yX/application/9enMPNZy86',
  'agent_manage_property/mAnO0qXPa6/utilities/moves/ob2wPlDEyO',
]) {
  const d = await go(BASE + u, 'detail ' + u);
  await crawlTabs(d);
}
save();

// 3) bulk data via in-page fetch (cookie auth)
await go(BASE + 'agent_home', 'home');
const hdrs = (api.find(r => r.url.includes('/search/tenancy')) || api[api.length - 1]).headers || {};
const H = Object.fromEntries(
  Object.entries(hdrs).filter(([k]) => !/^(sec-|user-agent|referer|accept-language|content-length)/i.test(k)),
);
fs.writeFileSync(path.join(OUT, 'hdr_names.json'), JSON.stringify(Object.keys(H)));
const f = (url, body) =>
  evalJs(`fetch(${JSON.stringify(url)}, {method:${JSON.stringify(body ? 'POST' : 'GET')}, credentials:'include',
  headers:${JSON.stringify({ ...H, 'content-type': 'application/json' })}, ${body ? 'body:' + JSON.stringify(JSON.stringify(body)) : ''}})
  .then(async r => ({status:r.status, body: await r.text()})).catch(e=>({status:0, body:String(e)}))`);
const C = '/api/v2/company/2653';
const data = {};
const grab = async (key, url, body) => {
  const r = await f(url, body);
  console.log('BULK', key, r.status, r.body.length);
  try {
    data[key] = JSON.parse(r.body);
  } catch {
    data[key] = r.body;
  }
};
await grab('landlords', C + '/search/landlord', { limit: 500, offset: 0, filter: {} });
await grab('tenancies', C + '/search/tenancy', { limit: 500, offset: 0, filter: { companyIds: { values: [2653] } } });
await grab('tenancies_archived', C + '/search/tenancy', {
  limit: 500,
  offset: 0,
  filter: { propertyArchivedStatus: 'archived', companyIds: { values: [2653] } },
});
await grab('prequal', C + '/prequal-applications', { limit: 500, offset: 0 });
await grab('moves', C + '/ums/moves', { limit: 500, offset: 0 });
await grab('referencing_open', C + '/referencing-applications', {
  limit: 500,
  offset: 0,
  filter: { outcome: null },
  sort: { field: 'move_in_date', direction: 'asc' },
});
await grab('agents', '/api/v2/bridge/get_agents?company_id=2653', {});
await grab('company', C);
await grab('settings', C + '/settings');
await grab('statistics', C + '/agent-home/statistics');
await grab('tenancy_counts', C + '/agent-home/tenancy-counts');
await grab('cert_stats', C + '/property-certificates/stats');
await grab('ending_soon', C + '/agent-home/tenancies-ending-soon');
await grab('drafts', C + '/agent-home/tenancy-list/drafts');
await grab('branding', '/api/v2/branding/oliversuites');
fs.writeFileSync(path.join(OUT, 'bulk.json'), JSON.stringify(data));

// per-property details (sampled from tenancies, cap 60)
const props = [...new Set(((data.tenancies && data.tenancies.results) || []).map(r => r.property.id))].slice(0, 60);
const pd = {};
for (const p of props) {
  const a = await f(C + '/property/' + p);
  const l = await f(C + '/property/' + p + '/landlord');
  pd[p] = {
    property: a.status === 200 ? JSON.parse(a.body) : null,
    landlord: l.status === 200 ? JSON.parse(l.body) : null,
  };
}
fs.writeFileSync(path.join(OUT, 'properties.json'), JSON.stringify(pd));
save();
console.log('DONE props', props.length);
await send('Target.closeTarget', { targetId });
process.exit(0);
