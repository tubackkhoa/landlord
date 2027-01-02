// Runs the real server on a throwaway data folder, with made-up host names.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let s;
before(async () => {
  s = await startServer();
});
after(() => s.stop());

test('only the platform and existing agencies answer', async () => {
  for (const h of ['nope.test.local', 'a.alpha.test.local', 'evil.com', 'alpha.test.local.evil.com']) {
    const r = await s.req(h, 'GET', '/');
    assert.equal(r.status, 404, h);
    assert.match(r.text, /Page not found/);
    assert.equal((await s.req(h, 'GET', '/api/context')).status, 404);
  }
  assert.equal((await s.req('alpha.test.local', 'GET', '/api/context')).json.agency.name, 'Alpha Homes');
  assert.equal((await s.req('test.local', 'GET', '/api/context')).json.kind, 'platform');
  assert.equal((await s.req('test.local', 'GET', '/')).headers.get('location'), '/admin');
  assert.equal((await s.req('test.local', 'GET', '/api/landlords')).status, 404);
});
test('agencies cannot see each other', async () => {
  const a = await s.login('alpha', 'ann@alpha.co', 'alpha-password'),
    b = await s.login('beta', 'bob@beta.co', 'beta-password');
  assert.equal((await a('POST', '/api/landlords', { name: 'Only Alpha', email: 'l@x.co' })).status, 201);
  assert.equal((await a('GET', '/api/landlords')).json.total, 1);
  assert.equal((await b('GET', '/api/landlords')).json.total, 0);
  assert.equal(
    (await s.req('beta.test.local', 'GET', '/api/landlords', null, a.cookie)).status,
    401,
    'cookie of another agency',
  );
  assert.equal(
    (
      await s.req('beta.test.local', 'POST', '/api/auth/login', {
        role: 'agent',
        username: 'ann@alpha.co',
        password: 'alpha-password',
      })
    ).status,
    401,
  );
  // uploads and other large bodies keep the right agency, also when both work at the same time
  const p = await Promise.all(
    [a, b].flatMap((u, i) =>
      Array.from({ length: 10 }, () =>
        u('POST', '/api/properties', {
          address: { address1: 'P' + i, address2: 'x'.repeat(60000), city: 'C', postcode: 'E1' },
        }),
      ),
    ),
  );
  assert(p.every(r => r.status === 201));
  for (const [i, u] of [a, b].entries())
    assert.deepEqual(
      [...new Set((await u('GET', '/api/properties?limit=50')).json.results.map(x => x.address.address1))],
      ['P' + i],
    );
});
test('every page of a new agency loads without data', async () => {
  const b = await s.login('beta', 'bob@beta.co', 'beta-password');
  for (const p of [
    'dashboard',
    'session',
    'kv/company',
    'rent',
    'rent-protection/products',
    'terms',
    'rent-protection/summary',
    'certificates-stats',
    'access-requests',
    'options/agents',
    'options/tenancies',
    'gmail/status',
    'tenancies',
    'policies',
    'claims',
    'export/tenancies.csv',
  ])
    assert.equal((await b('GET', '/api/' + p)).status, 200, p);
  assert.equal((await b('GET', '/api/session')).json.company.name, 'Beta Lets');
});
test('changes from another subdomain are refused', async () => {
  const a = await s.login('alpha', 'ann@alpha.co', 'alpha-password');
  assert.equal(
    (
      await s.req('alpha.test.local', 'POST', '/api/landlords', { name: 'X', email: 'x@x.co' }, a.cookie, {
        origin: 'http://beta.test.local',
      })
    ).status,
    403,
  );
});
test('passwords: change, and a limit on wrong guesses', async () => {
  const a = await s.login('alpha', 'ann@alpha.co', 'alpha-password');
  assert.equal((await a('POST', '/api/auth/password', { current: 'nope', password: 'long-enough-1' })).status, 400);
  assert.equal((await a('POST', '/api/auth/password', { current: 'alpha-password', password: 'short' })).status, 400);
  assert.equal(
    (await a('POST', '/api/auth/password', { current: 'alpha-password', password: 'long-enough-1' })).status,
    200,
  );
  assert.equal((await a('GET', '/api/session')).status, 200);
  await s.login('alpha', 'ann@alpha.co', 'long-enough-1');
  let r;
  for (let i = 0; i < 11; i++)
    r = await s.req('beta.test.local', 'POST', '/api/auth/login', { role: 'agent', username: 'zed', password: 'x' });
  assert.equal(r.status, 429);
});
test('Google answers go through the shared address back to the right agency', async () => {
  const st = await s.req('alpha.test.local', 'GET', '/api/auth/oauth/google/start?role=tenant'),
    u = new URL(st.headers.get('location'));
  assert.equal(u.searchParams.get('redirect_uri'), 'http://signin.test.local/api/auth/oauth/google/callback');
  const state = u.searchParams.get('state');
  assert.match(state, /^alpha\./);
  const r = await s.req('signin.test.local', 'GET', `/api/auth/oauth/google/callback?code=c&state=${state}`);
  assert.match(
    r.headers.get('location'),
    /^http:\/\/alpha\.test\.local(:\d+)?\/api\/auth\/oauth\/google\/finish\?code=c&state=alpha/,
  );
  assert.match(
    (await s.req('alpha.test.local', 'GET', `/api/auth/oauth/google/finish?code=c&state=${state}`)).headers.get(
      'location',
    ),
    /error=expired/,
    'without the cookie',
  );
  assert.equal(
    (await s.req('signin.test.local', 'GET', '/api/auth/oauth/google/callback?code=c&state=gone.x')).status,
    404,
  );
  assert.equal((await s.req('signin.test.local', 'GET', '/')).status, 404);
});
