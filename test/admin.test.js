import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let s, admin;
const P = '/api/admin/people';
before(async () => {
  s = await startServer();
  admin = await s.login('alpha', 'ann@alpha.co', 'alpha-password');
});
after(() => s.stop());
const add = async (name, email, more) => (await admin('POST', P, { name, email, ...more })).json;
const status = async (u, m, p, b) => (await u(m, p, b)).status;

test('an added agent signs in with the generated password and shares the agency data', async () => {
  const r = await add('Cat Agent', 'cat@alpha.co', { jobRole: 'Negotiator' });
  assert(r.password.length >= 10);
  assert.equal(r.person.level, 'agent');
  const cat = await s.login('alpha', 'CAT@alpha.co', r.password);
  assert.equal(await status(cat, 'POST', '/api/landlords', { name: 'Shared', email: 'shared@x.co' }), 201);
  assert.equal((await admin('GET', '/api/landlords')).json.results[0].name, 'Shared');
  assert.equal((await admin('GET', P)).json.counts.landlords, 1);
  assert(!JSON.stringify((await admin('GET', P)).json).includes(r.password));
  assert(!/"password"|"hash"/.test((await admin('GET', P)).text));
  // no admin rights
  for (const [m, p, b] of [
    ['GET', P],
    ['POST', P, { name: 'X', email: 'x@x.co' }],
    ['PUT', `${P}/${r.person.id}`, { level: 'super' }],
    ['DELETE', `${P}/${r.person.id}`],
    ['POST', '/api/agents', { fullname: 'X', email: 'x@x.co' }],
    ['PUT', `/api/agents/${r.person.id}`, { fullname: 'X' }],
    ['DELETE', `/api/agents/${r.person.id}`],
    ['PUT', `/api/Agents/${r.person.id}`, { fullname: 'X' }],
  ])
    assert.equal(await status(cat, m, p, b), 403, `${m} ${p}`);
  assert.equal(await status(cat, 'GET', '/api/agents'), 200);
  await assert.rejects(s.login('beta', 'cat@alpha.co', r.password));
});
test('the last super admin and your own account are protected', async () => {
  const me = (await admin('GET', P)).json.me,
    other = (await add('Dan', 'dan@alpha.co')).person;
  for (const [m, b] of [['PUT', { level: 'admin' }], ['PUT', { active: false }], ['DELETE']])
    assert.equal(await status(admin, m, `${P}/${me}`, b), 409);
  assert.equal(await status(admin, 'DELETE', `/api/agents/${me}`), 409);
  assert.equal(await status(admin, 'POST', `${P}/${me}/password`), 409);
  assert.equal(await status(admin, 'PUT', `${P}/${other.id}`, { level: 'super' }), 200);
  for (const [m, b] of [['PUT', { active: false }], ['DELETE']])
    assert.equal(await status(admin, m, `${P}/${me}`, b), 409, 'self, with another admin');
  assert.equal(await status(admin, 'DELETE', `/api/agents/${other.id}`), 200);
  await assert.rejects(s.login('alpha', 'dan@alpha.co', 'x'));
  assert.equal(await status(admin, 'PUT', `${P}/${me}`, { level: 'admin' }), 409, 'last again');
  assert.equal((await admin('GET', '/api/session')).json.userRoleGroup, 'Agency admin');
});
test('reset, turning off and deleting end sessions', async () => {
  const { person, password } = await add('Eve', 'eve@alpha.co'),
    u = `${P}/${person.id}`;
  let eve = await s.login('alpha', 'eve@alpha.co', password);
  const p2 = (await admin('POST', u + '/password')).json.password;
  assert.equal(await status(eve, 'GET', '/api/session'), 401);
  await assert.rejects(s.login('alpha', 'eve@alpha.co', password));
  eve = await s.login('alpha', 'eve@alpha.co', p2);
  await admin('PUT', u, { active: false });
  assert.equal(await status(eve, 'GET', '/api/session'), 401);
  await assert.rejects(s.login('alpha', 'eve@alpha.co', p2));
  await admin('PUT', u, { active: true });
  assert.equal(await status(eve, 'GET', '/api/session'), 401, 'old session stays ended');
  // a new email is the new login, and the current session goes on
  eve = await s.login('alpha', 'eve@alpha.co', p2);
  assert.equal(await status(admin, 'PUT', u, { email: 'eva@alpha.co' }), 200);
  assert.equal((await eve('GET', '/api/session')).json.user.email, 'eva@alpha.co');
  await s.login('alpha', 'eva@alpha.co', p2);
  assert.equal(await status(admin, 'DELETE', u), 200);
  assert.equal(await status(eve, 'GET', '/api/session'), 401);
});
test('someone listed without an account can be given access; bad input is refused', async () => {
  const row = (await admin('POST', '/api/agents', { fullname: 'Listed', email: 'listed@alpha.co' })).json;
  assert.equal((await admin('GET', P)).json.people.find(x => x.id === row.id).hasAccount, false);
  assert.equal(await status(admin, 'PUT', `${P}/${row.id}`, { active: true }), 409);
  assert.equal(await status(admin, 'POST', `${P}/${row.id}/access`, { password: 'chosen-password' }), 201);
  await s.login('alpha', 'listed@alpha.co', 'chosen-password');
  assert.equal(await status(admin, 'POST', `${P}/${row.id}/access`), 409);
  assert.equal(await status(admin, 'POST', P, { name: 'Twin', email: 'LISTED@alpha.co' }), 409);
  assert.equal(await status(admin, 'POST', P, { name: 'N', email: 'nope' }), 400);
  assert.equal(await status(admin, 'POST', P, { name: 'N', email: 'n@n.co', password: 'short' }), 400);
  assert(!(await admin('GET', P)).json.people.some(x => ['Twin', 'N'].includes(x.name)), 'nothing half created');
  assert.equal(await status(admin, 'DELETE', `${P}/999999`), 404);
});
test('several admins; a username can be changed by an admin and works at once', async () => {
  const { person, password } = await add('Two', 'two@alpha.co', { level: 'super' }),
    u = `${P}/${person.id}`,
    two = await s.login('alpha', 'two@alpha.co', password);
  assert.equal(await status(two, 'GET', P), 200);
  assert.equal(await status(two, 'PUT', u, { login: 'second' }), 200);
  assert.equal(await status(two, 'GET', P), 200, 'still signed in');
  await s.login('alpha', 'second', password);
  await assert.rejects(s.login('alpha', 'two@alpha.co', password));
  for (const login of ['', 'a b c', 'ab', 7]) assert.equal(await status(admin, 'PUT', u, { login }), 400);
  assert.equal(await status(admin, 'PUT', u, { login: 'ANN@alpha.co' }), 409);
  assert.equal(await status(admin, 'PUT', u, { email: 'new@alpha.co' }), 200);
  await s.login('alpha', 'second', password); // a username doesn't follow the email
  const me = (await admin('GET', P)).json.me;
  assert.equal(await status(two, 'PUT', `${P}/${me}`, { active: false }), 200, 'one super admin can turn off another');
  assert.equal(await status(admin, 'GET', P), 401);
});
test('a password set by someone else must be replaced before anything else works', async () => {
  const two = await s.login('alpha', 'second', 'x').catch(() => null);
  assert.equal(two, null);
  const b = await s.login('beta', 'bob@beta.co', 'beta-password'),
    { password } = (await b('POST', P, { name: 'Tim', email: 'tim@beta.co', level: 'super' })).json;
  const r = await s.req('beta.test.local', 'POST', '/api/auth/login', {
      role: 'agent',
      username: 'tim@beta.co',
      password,
    }),
    tim = s.as('beta.test.local', r.cookies[0]);
  assert.equal(r.json.user.mustChangePassword, true);
  for (const p of ['/api/landlords', P, '/api/session']) assert.equal(await status(tim, 'GET', p), 403, p);
  assert.equal(
    await status(tim, 'POST', '/api/auth/password', { current: password, password }),
    400,
    'the same one again',
  );
  assert.equal(
    await status(tim, 'POST', '/api/auth/password', { current: password, password: 'my-own-password' }),
    200,
  );
  assert.equal(await status(tim, 'GET', '/api/landlords'), 200);
  const log = (await b('GET', '/api/admin/log')).json;
  assert.equal(log[0].action, 'changed their own password');
  assert(!JSON.stringify(log).includes(password));
  assert.equal(await status(b, 'GET', '/api/auth/me'), 200);
});
test('admins manage agents; only super admins manage admins', async () => {
  const bob = await s.login('beta', 'bob@beta.co', 'beta-password'),
    make = async (name, level) => (await bob('POST', P, { name, email: `${name}@beta.co`, level })).json,
    me = (await bob('GET', P)).json.me;
  const mia = await make('mia', 'admin'),
    max = (await make('max', 'admin')).person,
    amy = (await make('amy')).person,
    m = await s.login('beta', 'mia@beta.co', mia.password);
  assert.equal(mia.person.level, 'admin');
  const list = (await m('GET', P)).json;
  assert.equal(list.isSuper, false);
  assert.equal(list.people.find(x => x.id === me).level, 'super');
  // agents, and her own details
  assert.equal(await status(m, 'POST', P, { name: 'Al', email: 'al@beta.co' }), 201);
  assert.equal(await status(m, 'PUT', `${P}/${amy.id}`, { jobRole: 'Lettings', active: false }), 200);
  assert.equal(await status(m, 'POST', `${P}/${amy.id}/password`), 201);
  assert.equal(await status(m, 'PUT', `${P}/${mia.person.id}`, { name: 'Mia M', login: 'mia' }), 200);
  // not admins, whichever way in, and no rights for herself or anyone else
  for (const id of [me, max.id])
    for (const [k, p, b] of [
      ['PUT', `${P}/${id}`, { active: false }],
      ['PUT', `${P}/${id}`, { level: 'agent' }],
      ['PUT', `${P}/${id}`, { name: 'X' }],
      ['PUT', `${P}/${id}`, { email: 'x@beta.co' }],
      ['PUT', `${P}/${id}`, { login: 'xxx' }],
      ['POST', `${P}/${id}/password`],
      ['DELETE', `${P}/${id}`],
      ['PUT', `/api/agents/${id}`, { email: 'x@beta.co' }],
      ['PUT', `/api/agents/${id}`, { fullname: 'X' }],
      ['DELETE', `/api/agents/${id}`],
    ])
      assert.equal(await status(m, k, p, b), 403, `${k} ${p} ${JSON.stringify(b)}`);
  for (const level of ['admin', 'super']) {
    for (const id of [amy.id, ...(level === 'super' ? [mia.person.id] : [])])
      assert.equal(await status(m, 'PUT', `${P}/${id}`, { level }), 403);
    assert.equal(await status(m, 'POST', P, { name: 'Z', email: 'z@beta.co', level }), 403);
  }
  const listed = (await m('POST', '/api/agents', { fullname: 'Lou', email: 'lou@beta.co' })).json;
  assert.equal(await status(m, 'POST', `${P}/${listed.id}/access`, { level: 'super' }), 403);
  assert(!(await bob('GET', P)).json.people.some(x => ['Z', 'X'].includes(x.name)), 'nothing changed');
  // the agency sets its own super admins
  assert.equal(await status(bob, 'PUT', `${P}/${max.id}`, { level: 'boss' }), 400);
  assert.equal(await status(bob, 'PUT', `${P}/${mia.person.id}`, { level: 'super' }), 200);
  assert.equal(await status(m, 'PUT', `${P}/${max.id}`, { level: 'agent' }), 200, 'works at once');
  assert(
    (await bob('GET', '/api/admin/log')).json.some(
      e => e.action === 'changed the role of' && e.target === 'Mia M' && e.detail === 'from admin to super admin',
    ),
  );
});
