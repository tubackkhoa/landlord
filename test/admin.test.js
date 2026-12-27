import { after, before, test } from 'node:test'; import assert from 'node:assert/strict'; import { startServer } from './helpers.js';
let s, admin; const P = '/api/admin/people';
before(async () => { s = await startServer(); admin = await s.login('alpha', 'ann@alpha.co', 'alpha-password'); }); after(() => s.stop());
const add = async (name, email, more) => (await admin('POST', P, { name, email, ...more })).json;
const status = async (u, m, p, b) => (await u(m, p, b)).status;

test('an added agent signs in with the generated password and shares the agency data', async () => {
  const r = await add('Cat Agent', 'cat@alpha.co', { jobRole: 'Negotiator' }); assert(r.password.length >= 10); assert.equal(r.person.isAdmin, false);
  const cat = await s.login('alpha', 'CAT@alpha.co', r.password);
  assert.equal(await status(cat, 'POST', '/api/landlords', { name: 'Shared', email: 'shared@x.co' }), 201);
  assert.equal((await admin('GET', '/api/landlords')).json.results[0].name, 'Shared'); assert.equal((await admin('GET', P)).json.counts.landlords, 1);
  assert(!JSON.stringify((await admin('GET', P)).json).includes(r.password)); assert(!/"password"|"hash"/.test((await admin('GET', P)).text));
  // no admin rights
  for (const [m, p, b] of [['GET', P], ['POST', P, { name: 'X', email: 'x@x.co' }], ['PUT', `${P}/${r.person.id}`, { isAdmin: true }], ['DELETE', `${P}/${r.person.id}`], ['POST', '/api/agents', { fullname: 'X', email: 'x@x.co' }], ['PUT', `/api/agents/${r.person.id}`, { fullname: 'X' }], ['DELETE', `/api/agents/${r.person.id}`], ['PUT', `/api/Agents/${r.person.id}`, { fullname: 'X' }]]) assert.equal(await status(cat, m, p, b), 403, `${m} ${p}`);
  assert.equal(await status(cat, 'GET', '/api/agents'), 200);
  await assert.rejects(s.login('beta', 'cat@alpha.co', r.password));
});
test('the last admin and your own account are protected', async () => {
  const me = (await admin('GET', P)).json.me, other = (await add('Dan', 'dan@alpha.co')).person;
  for (const [m, b] of [['PUT', { isAdmin: false }], ['PUT', { active: false }], ['DELETE']]) assert.equal(await status(admin, m, `${P}/${me}`, b), 409);
  assert.equal(await status(admin, 'DELETE', `/api/agents/${me}`), 409); assert.equal(await status(admin, 'POST', `${P}/${me}/password`), 409);
  assert.equal(await status(admin, 'PUT', `${P}/${other.id}`, { isAdmin: true }), 200);
  for (const [m, b] of [['PUT', { active: false }], ['DELETE']]) assert.equal(await status(admin, m, `${P}/${me}`, b), 409, 'self, with another admin');
  assert.equal(await status(admin, 'DELETE', `/api/agents/${other.id}`), 200); await assert.rejects(s.login('alpha', 'dan@alpha.co', 'x'));
  assert.equal(await status(admin, 'PUT', `${P}/${me}`, { isAdmin: false }), 409, 'last again'); assert.equal((await admin('GET', '/api/session')).json.userRoleGroup, 'Agency admin');
});
test('reset, turning off and deleting end sessions', async () => {
  const { person, password } = await add('Eve', 'eve@alpha.co'), u = `${P}/${person.id}`; let eve = await s.login('alpha', 'eve@alpha.co', password);
  const p2 = (await admin('POST', u + '/password')).json.password; assert.equal(await status(eve, 'GET', '/api/session'), 401); await assert.rejects(s.login('alpha', 'eve@alpha.co', password));
  eve = await s.login('alpha', 'eve@alpha.co', p2); await admin('PUT', u, { active: false }); assert.equal(await status(eve, 'GET', '/api/session'), 401); await assert.rejects(s.login('alpha', 'eve@alpha.co', p2));
  await admin('PUT', u, { active: true }); assert.equal(await status(eve, 'GET', '/api/session'), 401, 'old session stays ended');
  // a new email is the new login, and the current session goes on
  eve = await s.login('alpha', 'eve@alpha.co', p2); assert.equal(await status(admin, 'PUT', u, { email: 'eva@alpha.co' }), 200); assert.equal((await eve('GET', '/api/session')).json.user.email, 'eva@alpha.co');
  await s.login('alpha', 'eva@alpha.co', p2); assert.equal(await status(admin, 'DELETE', u), 200); assert.equal(await status(eve, 'GET', '/api/session'), 401);
});
test('someone listed without an account can be given access; bad input is refused', async () => {
  const row = (await admin('POST', '/api/agents', { fullname: 'Listed', email: 'listed@alpha.co' })).json;
  assert.equal((await admin('GET', P)).json.people.find(x => x.id === row.id).hasAccount, false); assert.equal(await status(admin, 'PUT', `${P}/${row.id}`, { active: true }), 409);
  assert.equal(await status(admin, 'POST', `${P}/${row.id}/access`, { password: 'chosen-password' }), 201); await s.login('alpha', 'listed@alpha.co', 'chosen-password'); assert.equal(await status(admin, 'POST', `${P}/${row.id}/access`), 409);
  assert.equal(await status(admin, 'POST', P, { name: 'Twin', email: 'LISTED@alpha.co' }), 409); assert.equal(await status(admin, 'POST', P, { name: 'N', email: 'nope' }), 400); assert.equal(await status(admin, 'POST', P, { name: 'N', email: 'n@n.co', password: 'short' }), 400);
  assert(!(await admin('GET', P)).json.people.some(x => ['Twin', 'N'].includes(x.name)), 'nothing half created'); assert.equal(await status(admin, 'DELETE', `${P}/999999`), 404);
});
test('several admins; a username can be changed by an admin and works at once', async () => {
  const { person, password } = await add('Two', 'two@alpha.co', { isAdmin: true }), u = `${P}/${person.id}`, two = await s.login('alpha', 'two@alpha.co', password);
  assert.equal(await status(two, 'GET', P), 200); assert.equal(await status(two, 'PUT', u, { login: 'second' }), 200); assert.equal(await status(two, 'GET', P), 200, 'still signed in');
  await s.login('alpha', 'second', password); await assert.rejects(s.login('alpha', 'two@alpha.co', password));
  for (const login of ['', 'a b c', 'ab', 7]) assert.equal(await status(admin, 'PUT', u, { login }), 400); assert.equal(await status(admin, 'PUT', u, { login: 'ANN@alpha.co' }), 409);
  assert.equal(await status(admin, 'PUT', u, { email: 'new@alpha.co' }), 200); await s.login('alpha', 'second', password); // a username doesn't follow the email
  const me = (await admin('GET', P)).json.me; assert.equal(await status(two, 'PUT', `${P}/${me}`, { active: false }), 200, 'one admin can turn off another'); assert.equal(await status(admin, 'GET', P), 401);
});
