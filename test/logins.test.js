// Tenants and landlords signing in with a password they chose through an emailed link. No email is really sent.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { startServer } from './helpers.js';

const H = 'alpha.test.local',
  PW = 'a-good-password';
let s, d;
before(async () => {
  s = await startServer();
  const a = await s.login('alpha', 'ann@alpha.co', 'alpha-password');
  for (const n of ['lena', 'max'])
    assert.equal((await a('POST', '/api/landlords', { name: n, email: n + '@x.co' })).status, 201);
  d = new DatabaseSync(path.join(s.dir, 'agencies', '1.db'));
  d.exec('PRAGMA busy_timeout = 3000');
});
after(() => {
  d.close();
  return s.stop();
});
const post = (p, b, cookie, host = H) => s.req(host, 'POST', '/api/auth/' + p, b, cookie),
  hash = t => crypto.createHash('sha256').update(t).digest('hex');
const links = email => d.prepare('SELECT * FROM password_links WHERE email = ?').all(email);
const link = (email, ms = 6e4) => {
  const t = crypto.randomUUID();
  d.prepare('INSERT INTO password_links VALUES (?, ?, ?, ?)').run(hash(t), 'landlord', email, Date.now() + ms);
  return t;
};
const signIn = (username, password, role = 'landlord', host = H) =>
  post('login', { role, username, password }, null, host);

test('asking for a link: same answer for everyone, stored only for known people, limited', async () => {
  assert.equal(
    (await post('password-link', { role: 'landlord', email: 'lena@x.co' })).status,
    503,
    'Gmail not connected',
  );
  const connect = () =>
    d.exec(
      "INSERT OR REPLACE INTO gmail (id, email, token, connected_at, broken) VALUES (1, 'g@x.co', 'unreadable', '', 0)",
    ); // fails before anything is sent
  const ask = async (email, role = 'landlord') => {
    connect();
    const r = await post('password-link', { role, email });
    await new Promise(ok => setTimeout(ok, 50));
    return r;
  }; // the link is made after the answer
  const known = await ask(' Lena@X.co '),
    unknown = await ask('who@x.co');
  assert.equal(known.status, 200);
  assert.equal(known.text, unknown.text);
  assert.equal(links('lena@x.co').length, 1);
  assert.equal(links('who@x.co').length, 0);
  await ask('lena@x.co', 'tenant');
  assert(
    links('lena@x.co').every(l => l.role === 'landlord'),
    'the wrong choice is corrected',
  );
  for (let i = 0; i < 4; i++) await ask('lena@x.co');
  assert.equal(links('lena@x.co').length, 3);
  assert.equal((await ask('not an email')).status, 400);
  assert.equal((await ask('ann@alpha.co', 'admin')).status, 400);
});
test('a link works once, replaces the password and ends other sessions', async () => {
  assert.equal((await signIn('lena@x.co', PW)).status, 401);
  const t = link('lena@x.co');
  assert.equal((await post('set-password', { token: t, password: 'short' })).status, 400);
  assert.equal(
    (await post('set-password', { token: t, password: PW }, null, 'beta.test.local')).status,
    410,
    'only at its own agency',
  );
  const r = await post('set-password', { token: t, password: PW });
  assert.equal(r.status, 200, r.text);
  assert.equal((await s.req(H, 'GET', '/api/landlord/home', null, r.cookies[0])).status, 200);
  assert.equal((await post('set-password', { token: t, password: PW })).status, 410);
  assert.equal(links('lena@x.co').length, 0);
  assert.equal((await signIn(' LENA@x.co', PW)).status, 200);
  assert.equal((await signIn('lena@x.co', PW, 'tenant')).status, 403);
  assert.equal((await signIn('lena@x.co', PW, 'agent')).status, 401);
  assert.equal((await signIn('lena@x.co', PW, 'landlord', 'beta.test.local')).status, 401);
  assert.equal((await post('set-password', { token: link('lena@x.co'), password: PW + '2' })).status, 200);
  assert.equal((await s.req(H, 'GET', '/api/landlord/home', null, r.cookies[0])).status, 401);
  assert.equal((await signIn('lena@x.co', PW)).status, 401);
  for (const token of [link('lena@x.co', -1), link('gone@x.co'), 'x', undefined, {}])
    assert.equal((await post('set-password', { token, password: PW })).status, 410);
});
test('too many wrong passwords; a new password unlocks', async () => {
  let r;
  for (let i = 0; i < 11; i++) r = await signIn('max@x.co', 'nope');
  assert.equal(r.status, 429);
  assert.equal((await post('set-password', { token: link('max@x.co'), password: PW })).status, 200);
  assert.equal((await signIn('max@x.co', PW)).status, 200);
});
test('a password alone gives nothing once the record is gone', async () => {
  const c = (await signIn('max@x.co', PW)).cookies[0];
  d.exec("DELETE FROM landlords WHERE json_extract(data, '$.email') = 'max@x.co'");
  assert.equal((await signIn('max@x.co', PW)).status, 403);
  assert.equal((await s.req(H, 'GET', '/api/landlord/home', null, c)).status, 401);
});
test('an agent who forgot their password gets a link too, and it stays separate from a tenant login', async () => {
  d.exec(
    "INSERT OR REPLACE INTO gmail (id, email, token, connected_at, broken) VALUES (1, 'g@x.co', 'unreadable', '', 0)",
  );
  const ask = email => post('password-link', { role: 'agent', email });
  assert.equal((await ask('nobody')).text, (await ask('ANN@alpha.co')).text);
  await new Promise(ok => setTimeout(ok, 80));
  const l = d.prepare("SELECT email FROM password_links WHERE role = 'agent'").all();
  assert.deepEqual(
    l.map(x => x.email),
    ['ann@alpha.co'],
  );
  const old = await signIn('ann@alpha.co', 'alpha-password', 'agent');
  assert.equal(old.status, 200, old.text);
  const t = crypto.randomUUID();
  d.prepare('INSERT INTO password_links VALUES (?, ?, ?, ?)').run(hash(t), 'agent', 'ann@alpha.co', Date.now() + 6e4);
  const r = await post('set-password', { token: t, password: PW });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.user.mustChangePassword, false);
  assert.equal((await s.req(H, 'GET', '/api/session', null, r.cookies[0])).status, 200);
  assert.equal((await s.req(H, 'GET', '/api/session', null, old.cookies[0])).status, 401, 'other sessions end');
  assert.equal((await signIn('ann@alpha.co', PW, 'agent')).status, 200);
  assert.equal((await signIn('ann@alpha.co', 'alpha-password', 'agent')).status, 401);
  assert.equal(d.prepare("SELECT count(*) n FROM logins WHERE email = 'ann@alpha.co'").get().n, 0);
  d.exec("UPDATE accounts SET active = 0 WHERE login = 'ann@alpha.co'");
  const t2 = crypto.randomUUID();
  d.prepare('INSERT INTO password_links VALUES (?, ?, ?, ?)').run(hash(t2), 'agent', 'ann@alpha.co', Date.now() + 6e4);
  assert.equal((await post('set-password', { token: t2, password: PW })).status, 410, 'not for a closed account');
});
