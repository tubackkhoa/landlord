// Stripe with test and live keys, against a pretend Stripe
import { after, before, test } from 'node:test';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

const TEST = 'sk_test_' + 'a'.repeat(24),
  LIVE = 'sk_live_' + 'b'.repeat(24),
  sessions = new Map(),
  seen = [];
let s, agent, d, stripe;
before(async () => {
  stripe = http.createServer(async (req, res) => {
    let body = '';
    for await (const x of req) body += x;
    const key = req.headers.authorization?.slice(7),
      p = new URLSearchParams(body),
      send = (status, o) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(o));
      },
      id = decodeURIComponent(req.url.split('/')[4]?.split('?')[0] || '');
    if (![TEST, LIVE].includes(key)) return send(401, { error: { type: 'invalid_request_error' } });
    if (req.url.includes('?limit=1')) return send(200, { data: [] });
    if (req.method === 'POST' && !id) {
      const x = {
        id: `cs_${sessions.size}`,
        key,
        url: 'https://checkout.stripe.com/x',
        status: 'open',
        payment_status: 'unpaid',
        currency: p.get('line_items[0][price_data][currency]'),
        amount_total: +p.get('line_items[0][price_data][unit_amount]'),
      };
      sessions.set(x.id, x);
      seen.push(p);
      return send(200, x);
    }
    const x = sessions.get(id);
    if (!x || x.key !== key) return send(404, { error: {} });
    if (req.url.endsWith('/expire')) x.status = 'expired';
    send(200, x);
  });
  await new Promise(r => stripe.listen(0, '127.0.0.1', r));
  s = await startServer({ STRIPE_API: `http://127.0.0.1:${stripe.address().port}` });
  agent = await s.login('alpha', 'ann@alpha.co', 'alpha-password');
  d = new DatabaseSync(path.join(s.dir, 'agencies', '1.db'));
  d.exec('PRAGMA busy_timeout = 3000');
});
after(() => {
  d.close();
  stripe.close();
  return s.stop();
});
const as = (role, email) => {
  const token = crypto.randomUUID();
  d.prepare('INSERT INTO sessions (token, role, email, provider, expires_at) VALUES (?, ?, ?, ?, ?)').run(
    crypto.createHash('sha256').update(token).digest('hex'),
    role,
    email,
    'test',
    Date.now() + 1e6,
  );
  return s.as('alpha.test.local', 'gl_session=' + token);
};
const ok = async (u, m, p, b) => {
  const r = await u(m, p, b);
  assert(r.status < 300, `${m} ${p}: ${r.status} ${r.text}`);
  return r.json;
};
const no = async (status, u, m, p, b) => {
  const r = await u(m, p, b);
  assert.equal(r.status, status, `${m} ${p}: ${r.status} ${r.text}`);
  return r.json?.error;
};
const pay = (x, more) => Object.assign(sessions.get(x), { status: 'complete', payment_status: 'paid' }, more),
  last = () => [...sessions.keys()].at(-1);
let n = 0;
const signed = async () => {
  // a tenancy that everyone signed
  const k = ++n,
    p = await ok(agent, 'POST', '/api/properties', {
      address: { address1: `${k} Pay Street`, city: 'Leeds', postcode: 'LS1 1AA' },
    }),
    t = await ok(agent, 'POST', '/api/tenancies', {
      propertyId: p.id,
      type: 'ASSURED',
      stage: 1,
      startDate: new Date(Date.now() + 864e6).toISOString().slice(0, 10),
      monthlyRent: 1000,
      deposit: 1150,
      holdingDeposit: 200,
      tenants: [{ forename: 'Tom', surname: 'Tenant', email: `tom${k}@x.co` }],
    });
  const row = JSON.parse(d.prepare('SELECT data FROM tenancies WHERE id = ?').get(t.id).data);
  row.tenancy.stage = 7;
  Object.assign(row.detail.tenants[0], { stage: 7, allSigned: true, signedAt: 'x' });
  d.prepare('UPDATE tenancies SET data = ? WHERE id = ?').run(JSON.stringify(row), t.id);
  return { t, tom: as('tenant', `tom${k}@x.co`), at: `/api/tenancies/${t.id}` };
};
const full = x => ok(agent, 'GET', x.at + '/full');

test('keys: checked with Stripe, stored encrypted, never sent back, admins only', async () => {
  const put = key => agent('PUT', '/api/connections/stripe/key', { key });
  assert.equal((await put('pk_test_' + 'a'.repeat(24))).status, 400);
  assert.equal((await put('sk_test_' + 'z'.repeat(24))).status, 502);
  assert.equal((await ok(agent, 'GET', '/api/connections'))[0].mode, 'off');
  await no(409, agent, 'PUT', '/api/connections/stripe/mode', { mode: 'test' });
  const r = await put(TEST);
  assert.equal(r.status, 200);
  assert.equal(r.json.mode, 'test');
  assert(!r.text.includes(TEST));
  assert(!(await agent('GET', '/api/connections')).text.includes(TEST));
  assert(!d.prepare('SELECT key FROM connections').get().key.includes('aaaa'));
  const p = await ok(agent, 'POST', '/api/admin/people', { name: 'Al Agent', email: 'al@alpha.co' }),
    al = await s.login('alpha', 'al@alpha.co', p.password);
  await no(403, al, 'PUT', '/api/connections/stripe/key', { key: TEST });
  await no(403, al, 'PUT', '/api/connections/stripe/mode', { mode: 'off' });
  await no(404, agent, 'PUT', '/api/connections/constructor/key', { key: TEST });
});
test('a test payment changes nothing, and tenants cannot start one', async () => {
  const x = await signed();
  await no(409, x.tom, 'POST', '/api/tenant/pay');
  assert.equal((await ok(x.tom, 'GET', '/api/tenant/me')).moveInMonies.online, false);
  assert.match((await ok(agent, 'POST', x.at + '/test-payment')).url, /^https:\/\/checkout/);
  assert.equal(seen.at(-1).get('line_items[0][price_data][unit_amount]'), '195000');
  assert.equal(seen.at(-1).get('adaptive_pricing[enabled]'), 'false', 'rent is paid in pounds');
  pay(last());
  const [p] = await ok(agent, 'POST', x.at + '/payments/check');
  assert.equal(p.status, 'paid');
  const f = await full(x);
  assert.equal(f.moveInPayment.receivedAt, null);
  assert(f.detail.log.some(l => /TEST payment/.test(l.eventMessage[0])));
});
test('live: the tenant pays once, and the tenancy counts as paid', async () => {
  await ok(agent, 'PUT', '/api/connections/stripe/key', { key: LIVE });
  assert.equal((await ok(agent, 'GET', '/api/connections'))[0].mode, 'test', 'live is switched on by hand');
  await ok(agent, 'PUT', '/api/connections/stripe/mode', { mode: 'live' });
  const x = await signed();
  await no(409, agent, 'POST', x.at + '/test-payment');
  assert.equal((await ok(x.tom, 'GET', '/api/tenant/me')).moveInMonies.online, true);
  await ok(x.tom, 'POST', '/api/tenant/pay');
  const first = last();
  await ok(x.tom, 'POST', '/api/tenant/pay');
  assert.equal(sessions.get(first).status, 'expired', 'one open payment page');
  assert.equal((await ok(x.tom, 'POST', '/api/tenant/pay/check')).moveInMonies.shouldPay, true);
  Object.assign(sessions.get(last()), { status: 'complete' });
  assert.equal((await ok(x.tom, 'POST', '/api/tenant/pay/check')).moveInMonies.processing, true);
  await no(409, x.tom, 'POST', '/api/tenant/pay');
  pay(last());
  assert.equal((await ok(x.tom, 'POST', '/api/tenant/pay/check')).moveInMonies.shouldPay, false);
  const f = await full(x);
  assert.match(f.detail.moveIn.receivedBy, /Tom Tenant, online/);
  assert.equal(f.onlinePayments[0].problem, null);
  await no(409, x.tom, 'POST', '/api/tenant/pay');
  const rents = () =>
    d.prepare("SELECT count(*) n FROM rent_payments WHERE json_extract(data, '$.tenancyId') = ?").get(x.t.id).n;
  assert.equal(rents(), 1);
  await ok(agent, 'POST', x.at + '/payments/check');
  assert.equal(rents(), 1);
});
test('live: a payment that does not fit is flagged for the agent', async () => {
  const a = await signed();
  await ok(a.tom, 'POST', '/api/tenant/pay');
  await ok(agent, 'PUT', a.at + '/move-in-payment', { received: true });
  pay(last());
  assert.match((await ok(agent, 'POST', a.at + '/payments/check'))[0].problem, /paid twice/);
  const b = await signed();
  await ok(b.tom, 'POST', '/api/tenant/pay');
  pay(last(), { amount_total: 100 });
  assert.match((await ok(agent, 'POST', b.at + '/payments/check'))[0].problem, /another amount/);
  assert.equal((await full(b)).moveInPayment.receivedAt, null);
  await ok(agent, 'DELETE', '/api/connections/stripe/key/live');
  assert.equal((await ok(agent, 'GET', '/api/connections'))[0].mode, 'off');
});
test('test services: off at first, admins switch them, and a tenancy never changes', async () => {
  const x = await signed(),
    at = x.at + '/test-services';
  assert.equal((await ok(agent, 'GET', at)).on, false);
  await no(409, agent, 'POST', at, { service: 'all', outcome: 'ok' });
  const al = await s.login('alpha', 'al@alpha.co', 'x').catch(() => null);
  assert.equal(al, null);
  await ok(agent, 'PUT', '/api/test-services', { on: true });
  const before = JSON.stringify(await full(x));
  for (const b of [
    { service: 'x', outcome: 'ok' },
    { service: 'credit', outcome: 'maybe' },
  ])
    await no(400, agent, 'POST', at, b);
  const all = await ok(agent, 'POST', at, { service: 'all', outcome: 'ok' });
  assert.equal(Object.keys(all.results).length, all.services.length);
  assert(Object.values(all.results).every(r => r.lines.length && !/undefined|NaN/.test(r.lines.join())));
  const bad = await ok(agent, 'POST', at, { service: 'all', outcome: 'problem' });
  assert(Object.values(bad.results).every(r => r.outcome === 'problem' && r.lines.length));
  assert.equal(JSON.stringify(await full(x)), before, 'the tenancy is the same');
  await no(403, x.tom, 'GET', at);
  assert.deepEqual((await ok(agent, 'DELETE', at)).results, {});
});
