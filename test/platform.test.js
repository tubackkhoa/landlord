import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './helpers.js';

const P = 'test.local',
  URL_ = '/api/platform/agencies';
let s, boss;
before(async () => {
  s = await startServer();
  const r = await s.req(P, 'POST', '/api/platform/login', { username: 'boss', password: 'boss-password' });
  assert.equal(r.status, 200);
  boss = s.as(P, r.cookies[0]);
});
after(() => s.stop());

// node's http client leaves out the length of a DELETE body, browsers send it
const del = (u, b, cookie) => s.req(P, 'DELETE', u, b, cookie, { 'content-length': String(JSON.stringify(b).length) });
const input = { name: 'Gamma Lets', subdomain: 'gamma', adminName: 'Gail Gamma', adminEmail: 'gail@gamma.co' };

test('only the platform admin, only on the platform site', async () => {
  for (const [m, u] of [
    ['GET', URL_],
    ['POST', URL_],
    ['PUT', URL_ + '/1'],
    ['DELETE', URL_ + '/1'],
    ['GET', URL_ + '/1/admins'],
    ['POST', URL_ + '/1/admins'],
    ['PUT', URL_ + '/1/admins/1'],
    ['POST', URL_ + '/1/admins/1/password'],
  ])
    assert.equal((await (m === 'DELETE' ? del(u, {}) : s.req(P, m, u, m === 'GET' ? null : {}))).status, 401, m + u);
  assert.equal((await s.req(P, 'POST', '/api/platform/login', { username: 'boss', password: 'no' })).status, 401);
  assert.notEqual((await s.req('alpha.test.local', 'GET', URL_, null, boss.cookie)).status, 200);
  const agent = await s.login('alpha', 'ann@alpha.co', 'alpha-password');
  assert.equal((await s.req(P, 'GET', URL_, null, agent.cookie)).status, 401);
  assert.equal((await s.req(P, 'POST', '/api/platform/login', null)).status, 400);
});
test('bad input', async () => {
  for (const [patch, status] of [
    [{ subdomain: 'alpha' }, 409],
    [{ subdomain: 'ALPHA ' }, 409],
    [{ subdomain: 'www' }, 409],
    [{ subdomain: 'a.b' }, 400],
    [{ subdomain: '-a' }, 400],
    [{ subdomain: '' }, 400],
    [{ subdomain: { a: 1 } }, 400],
    [{ name: ' ' }, 400],
    [{ name: 5 }, 400],
    [{ adminEmail: 'x' }, 400],
    [{ adminName: '' }, 400],
  ]) {
    const r = await boss('POST', URL_, { ...input, ...patch });
    assert.equal(r.status, status, JSON.stringify(patch));
    assert(r.json.error);
  }
  assert.equal((await boss('GET', URL_)).json.length, 2);
});
test('an agency: create, use, reset, rename, suspend, delete', async () => {
  assert.equal((await s.req('gamma.test.local', 'GET', '/')).status, 404);
  const made = await boss('POST', URL_, input);
  assert.equal(made.status, 201);
  const { agency, password } = made.json,
    u = `${URL_}/${agency.id}`;
  const gail = await s.login('gamma', 'gail@gamma.co', password);
  assert.equal((await gail('GET', '/api/landlords')).json.total, 0);
  assert.equal((await gail('GET', '/api/session')).json.company.name, 'Gamma Lets');
  assert.equal((await gail('POST', '/api/landlords', { name: 'L', email: 'l@l.co' })).status, 201);
  const row = (await boss('GET', URL_)).json.find(a => a.id === agency.id);
  assert.deepEqual(row.counts, { agents: 1, landlords: 1, properties: 0, tenancies: 0 });
  assert(!JSON.stringify(row).includes(password));

  const [admin] = (await boss('GET', u + '/admins')).json.admins;
  assert.equal(admin.login, 'gail@gamma.co');
  assert(!('password' in admin));
  const next = (await boss('POST', `${u}/admins/${admin.id}/password`)).json;
  assert.equal((await gail('GET', '/api/session')).status, 401, 'old session ended');
  await assert.rejects(s.login('gamma', 'gail@gamma.co', password));
  await s.login('gamma', 'gail@gamma.co', next.password);
  assert.equal((await boss('POST', u + '/admins/99/password')).status, 404);

  assert.equal((await boss('PUT', u, { subdomain: 'beta' })).status, 409);
  assert.equal((await boss('PUT', u, { active: 'no' })).status, 400);
  assert.equal((await boss('PUT', u, {})).status, 400);
  assert.equal((await boss('PUT', u, { subdomain: 'gamma2', name: 'Gamma Two' })).json.name, 'Gamma Two');
  assert.equal((await s.req('gamma.test.local', 'GET', '/api/context')).status, 404);
  await s.login('gamma2', 'gail@gamma.co', next.password);
  await boss('PUT', u, { active: false });
  assert.equal((await s.req('gamma2.test.local', 'GET', '/')).status, 404);
  await boss('PUT', u, { active: true });
  assert.equal((await s.req('gamma2.test.local', 'GET', '/api/context')).status, 200);

  assert.equal((await del(u, { subdomain: 'gamma' }, boss.cookie)).status, 400);
  assert.equal((await del(u, { subdomain: 'gamma2' }, boss.cookie)).status, 200);
  assert.equal((await s.req('gamma2.test.local', 'GET', '/api/context')).status, 404);
  assert.equal(fs.readdirSync(path.join(s.dir, 'deleted')).length, 1);
  assert.equal((await boss('PUT', u, { name: 'x' })).status, 404);
  const again = await boss('POST', URL_, { ...input, subdomain: 'gamma2' });
  assert.equal(again.status, 201);
  assert.equal(again.json.agency.counts.landlords, 0);
  assert.notEqual(again.json.agency.id, agency.id);
});
test('the super admin can take an agency back from a bad admin, without seeing its agents', async () => {
  const u = URL_ + '/2/admins',
    bob = await s.login('beta', 'bob@beta.co', 'beta-password');
  await bob('POST', '/api/admin/people', { name: 'Private Pam', email: 'pam@beta.co' });
  const [b0] = (await boss('GET', u)).json.admins;
  assert.equal((await boss('PUT', `${u}/${b0.id}`, { active: false })).status, 409, 'the only admin');
  assert.equal((await boss('PUT', `${u}/${b0.id}`, { active: 1 })).status, 400);
  const made = await boss('POST', u, { name: 'New Nia', email: 'nia@beta.co' });
  assert.equal(made.status, 201);
  assert.equal((await boss('POST', u, { name: 'N', email: 'NIA@beta.co' })).status, 409);
  assert.equal((await boss('PUT', `${u}/${b0.id}`, { active: false })).status, 200);
  assert.equal((await bob('GET', '/api/session')).status, 401);
  await assert.rejects(s.login('beta', 'bob@beta.co', 'beta-password'));
  const text = (await boss('GET', u)).text;
  assert.doesNotMatch(text, /Pam|pam@/, 'agents stay private');
  assert.doesNotMatch(text, new RegExp(made.json.password));
  const nia = await s.login('beta', 'nia@beta.co', made.json.password),
    log = (await nia('GET', '/api/admin/log')).json;
  assert(
    log.some(e => e.platform && e.action === 'turned off access for' && e.target === 'Bob Beta'),
    'the agency sees it',
  );
  assert(log.some(e => e.target === 'Private Pam' && e.actor === 'Bob Beta'));
  const pam = await boss('POST', u, { name: 'Pam', email: 'pam@beta.co' });
  assert.deepEqual(pam.json, { login: 'pam@beta.co', existing: true });
  const id = (await boss('GET', u)).json.admins.find(a => a.login === 'pam@beta.co').id;
  assert.equal((await boss('PUT', `${u}/${id}`, { level: 'agent' })).status, 200);
  assert.equal((await boss('PUT', `${u}/${id}`, { active: false })).status, 404, 'agents are out of reach');
  await boss('PUT', `${u}/${b0.id}`, { active: true });
  await s.login('beta', 'bob@beta.co', 'beta-password');
});
test('signing out, and the limit on wrong passwords', async () => {
  const r = await s.req(P, 'POST', '/api/platform/login', { username: 'boss', password: 'boss-password' }),
    other = s.as(P, r.cookies[0]);
  await other('POST', '/api/platform/logout');
  assert.equal((await other('GET', URL_)).status, 401);
  assert.equal((await boss('GET', URL_)).status, 200);
  let x;
  for (let i = 0; i < 11; i++) x = await s.req(P, 'POST', '/api/platform/login', { username: 'boss', password: 'x' });
  assert.equal(x.status, 429);
});
