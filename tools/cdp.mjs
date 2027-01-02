// Minimal Chrome DevTools Protocol helper: attaches to the user's running Chrome
// (chrome://inspect/#remote-debugging enabled), opens a tab, records API traffic.
import WebSocket from 'ws';
import fs from 'node:fs';
import path from 'node:path';

export const ORIGIN = process.env.ORIGIN || 'https://oliversuites.goodlord.co';

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function connect({ out, apiFilter = u => u.includes('goodlord.co/api'), attach = process.env.ATTACH }) {
  const port = fs
    .readFileSync(process.env.HOME + '/Library/Application Support/Google/Chrome/DevToolsActivePort', 'utf8')
    .split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port[0]}${port[1]}`, { perMessageDeflate: false });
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
  await new Promise((r, j) => {
    ws.on('open', r);
    ws.on('error', j);
  });
  // attach to an existing tab (keeps tab-scoped sessions, e.g. tenant/landlord logins) or open a new one
  let targetId = attach;
  if (attach === 'goodlord')
    targetId = (await send('Target.getTargets')).targetInfos.find(
      t => t.type === 'page' && t.url.includes('goodlord.co'),
    )?.targetId;
  if (!targetId) targetId = (await send('Target.createTarget', { url: 'about:blank' })).targetId;
  const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Network.enable', { maxResourceBufferSize: 50e6, maxTotalBufferSize: 300e6 }, s);
  await send('Page.enable', {}, s);
  await send('Runtime.enable', {}, s);

  const reqs = new Map();
  const api = [];
  let page = '';
  const auth = {};
  listeners.push(async m => {
    if (m.method === 'Network.requestWillBeSent') {
      const r = m.params;
      if (!['XHR', 'Fetch'].includes(r.type) || !apiFilter(r.request.url)) return;
      if (r.request.headers['Azure-Bearer']) auth.token = r.request.headers['Azure-Bearer'];
      reqs.set(r.requestId, { url: r.request.url, method: r.request.method, postData: r.request.postData, page });
    }
    if (m.method === 'Network.responseReceived' && reqs.has(m.params.requestId))
      reqs.get(m.params.requestId).status = m.params.response.status;
    if (m.method === 'Network.loadingFailed') reqs.delete(m.params.requestId);
    if (m.method === 'Network.loadingFinished' && reqs.has(m.params.requestId)) {
      const r = reqs.get(m.params.requestId);
      reqs.delete(m.params.requestId);
      try {
        const b = await send('Network.getResponseBody', { requestId: m.params.requestId }, s);
        r.body = b.base64Encoded ? null : b.body;
      } catch {
        r.body = null;
      }
      api.push(r);
    }
  });

  const evalJs = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, s);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval error');
    return r.result.value;
  };
  const idle = async (ms = 2500) => {
    await sleep(ms);
    for (let i = 0; i < 16 && reqs.size; i++) await sleep(500);
  };
  const href = () => evalJs('location.href');

  const boot = async hash => {
    if (attach && (await href()).startsWith(ORIGIN + '/#/'))
      await evalJs(`location.hash = ${JSON.stringify('#' + hash)}`);
    else await send('Page.navigate', { url: ORIGIN + '/#' + hash }, s);
    for (let i = 0; i < 60; i++) {
      await sleep(1000);
      // auth "continue" pages (tenant/landlord pools): click "Sign in as …" / "Continue"
      if (/-auth\.goodlord\.co|\/login/.test(await href().catch(() => '')))
        await evalJs(
          `(() => { const b = [...document.querySelectorAll('button, a, [role=button], input[type=submit]')].find(e => /sign in as|continue as|^continue$/i.test((e.innerText || e.value || '').trim())); if (b) { b.click(); return true; } })()`,
        ).catch(() => {});
      if (
        await evalJs(
          `location.href.startsWith('${ORIGIN}/#/') && !location.href.includes('/login') && document.body.innerText.length > 300`,
        ).catch(() => false)
      ) {
        await idle(2000);
        return true;
      }
    }
    throw new Error('boot failed at ' + (await href()));
  };
  // SPA navigation via hash; re-boots if auth redirect kicked in
  const go = async hash => {
    page = hash;
    await evalJs(`location.hash = ${JSON.stringify('#' + hash)}`);
    await idle(3000);
    if (!(await href()).startsWith(ORIGIN + '/#/')) {
      await boot(hash);
    }
    return href();
  };

  let n = 0;
  const pages = [];
  fs.mkdirSync(path.join(out, 'html'), { recursive: true });
  fs.mkdirSync(path.join(out, 'shots'), { recursive: true });
  const snap = async label => {
    const info = await evalJs(`({href:location.href,title:document.title,text:document.body.innerText.slice(0,30000),
      html:(document.querySelector('main, #root, body')||document.body).outerHTML,
      links:[...new Set([...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href')))]})`);
    const k = String(n++).padStart(3, '0');
    fs.writeFileSync(path.join(out, 'html', k + '.html'), info.html);
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 50 }, s);
    fs.writeFileSync(path.join(out, 'shots', k + '.jpg'), Buffer.from(shot.data, 'base64'));
    const rec = { k, label, href: info.href, title: info.title, text: info.text, links: info.links };
    pages.push(rec);
    save();
    console.log('SNAP', k, label, '->', info.href.replace(ORIGIN, ''));
    return rec;
  };
  const save = () => {
    fs.writeFileSync(path.join(out, 'pages.json'), JSON.stringify(pages, null, 1));
    fs.writeFileSync(path.join(out, 'api.json'), JSON.stringify(api, null, 1));
  };
  const close = async () => {
    save();
    if (!attach) await send('Target.closeTarget', { targetId });
    ws.close();
  };
  return { auth, send, evalJs, idle, href, boot, go, snap, save, close, api, pages, session: s };
}
