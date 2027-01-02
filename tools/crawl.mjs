import fs from 'fs';
import WebSocket from 'ws';
import path from 'path';

const OUT = process.argv[2];
const START = 'https://oliversuites.goodlord.co/#/company/glaBPYGy06/agent_home';
const MAX_PAGES = +(process.env.MAX_PAGES || 120);
const port = fs
  .readFileSync(process.env.HOME + '/Library/Application Support/Google/Chrome/DevToolsActivePort', 'utf8')
  .split('\n');
const ws = new WebSocket(`ws://127.0.0.1:${port[0]}${port[1]}`, { perMessageDeflate: false });
fs.mkdirSync(path.join(OUT, 'pages'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });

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
    if (!['XHR', 'Fetch'].includes(r.type)) return;
    reqs.set(r.requestId, {
      url: r.request.url,
      method: r.request.method,
      postData: r.request.postData,
      page: currentPage,
    });
  }
  if (m.method === 'Network.responseReceived' && reqs.has(m.params.requestId)) {
    Object.assign(reqs.get(m.params.requestId), { status: m.params.response.status, mime: m.params.response.mimeType });
  }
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
    console.log('API', r.method, r.status, r.url.slice(0, 140));
  }
});

await new Promise(r => ws.on('open', r));
console.log('connected');
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
await send('Network.enable', { maxResourceBufferSize: 50e6, maxTotalBufferSize: 200e6 }, s);
await send('Page.enable', {}, s);
await send('Runtime.enable', {}, s);

const evalJs = async expr =>
  (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, s)).result.value;
const BAD = /logout|sign_out|signout|delete|destroy|remove|cancel|archive|download|export|print|mailto|tel:/i;
const norm = u => u.split('?')[0].replace(/\/$/, '');
const seen = new Set();
const queue = [START];
const pages = [];
const patternCount = {};
const pattern = u =>
  norm(u)
    .replace(/[A-Za-z0-9]{10}(?=\/|$)/g, ':id')
    .replace(/\/\d+(?=\/|$)/g, '/:n');

while (queue.length && pages.length < MAX_PAGES) {
  const url = queue.shift();
  const key = norm(url);
  if (seen.has(key)) continue;
  seen.add(key);
  const pat = pattern(url);
  patternCount[pat] = (patternCount[pat] || 0) + 1;
  if (patternCount[pat] > 3) continue; // sample at most 3 pages per route pattern
  currentPage = url;
  console.log('\n=== PAGE', pages.length, url);
  await send('Page.navigate', { url }, s);
  await sleep(pages.length === 0 ? 7000 : 3500);
  // wait for network idle-ish
  for (let i = 0; i < 10 && reqs.size; i++) await sleep(500);
  const info = await evalJs(`(() => {
    const links = [...document.querySelectorAll('a[href]')].map(a => a.href).filter(h => h.startsWith(location.origin));
    return { title: document.title, href: location.href, links: [...new Set(links)],
      text: document.body.innerText.slice(0, 20000), html: document.body.outerHTML };
  })()`);
  if (!info) continue;
  const n = String(pages.length).padStart(3, '0');
  fs.writeFileSync(path.join(OUT, 'pages', n + '.html'), info.html);
  if (pages.length < 40) {
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 60 }, s);
    fs.writeFileSync(path.join(OUT, 'shots', n + '.jpg'), Buffer.from(shot.data, 'base64'));
  }
  pages.push({ n, url, final: info.href, title: info.title, text: info.text, links: info.links });
  for (let l of info.links) {
    const u = new URL(l);
    if (u.hash.startsWith('#/')) l = u.origin + '/' + u.hash;
    else if (u.pathname.length > 1) l = u.origin + '/#' + u.pathname + u.search;
    else continue;
    if (!BAD.test(l) && !seen.has(norm(l))) queue.push(l);
  }
  fs.writeFileSync(path.join(OUT, 'pages.json'), JSON.stringify(pages, null, 1));
  fs.writeFileSync(path.join(OUT, 'api.json'), JSON.stringify(api, null, 1));
}

// grab css/asset info from first page
const assets = await evalJs(`[...document.querySelectorAll('link[rel=stylesheet],script[src]')].map(e=>e.href||e.src)`);
fs.writeFileSync(path.join(OUT, 'assets.json'), JSON.stringify(assets, null, 1));
fs.writeFileSync(path.join(OUT, 'api.json'), JSON.stringify(api, null, 1));
console.log('DONE pages', pages.length, 'api', api.length);
await send('Target.closeTarget', { targetId });
process.exit(0);
