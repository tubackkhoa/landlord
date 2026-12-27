// Platform site (smartprop.ai/admin): manages agencies. One super admin, set by PLATFORM_ADMIN_USERNAME and
// PLATFORM_ADMIN_PASSWORD_HASH (made by `npm run hash-password`). Changing the password signs out every session.
import crypto from 'node:crypto';
import express from 'express';
import { db, repo, runAs } from './db.js';
import { agencyOrigin, checkSubdomain, createAgency, deleteAgency, getAgency, listAgencies, platformDb, updateAgency } from './agencies.js';
import { endSessions, setPassword } from './accounts.js';
import { cookie, parseCookies } from './auth.js';
import { checkPassword, countTry, isHash, randomPassword, tooManyTries } from './passwords.js';

const COOKIE = 'platform_session', HOURS = 12;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const sha = s => crypto.createHash('sha256').update(String(s ?? '')).digest();
const credentials = () => { const { PLATFORM_ADMIN_USERNAME: username, PLATFORM_ADMIN_PASSWORD_HASH: hash } = process.env; return username && isHash(hash) ? { username, hash } : null; };
// The stored value depends on the password too, so old sessions stop working when it changes
const tokenHash = token => crypto.createHmac('sha256', sha(credentials().hash)).update(token).digest('hex');
const sessionOf = req => {
  const token = credentials() && parseCookies(req.headers.cookie)[COOKIE];
  return token ? platformDb.prepare('SELECT token FROM sessions WHERE token = ? AND expires_at > ?').get(tokenHash(token), Date.now()) : null;
};

const text = (v, label, { required = false, max = 100 } = {}) => {
  if (v != null && typeof v !== 'string') fail(400, `${label} must be text`);
  const s = (v || '').replace(/\s+/g, ' ').trim();
  if (required && !s) fail(400, `${label} is required`);
  if (s.length > max) fail(400, `${label} is too long`);
  return s;
};
const email = (v, label, required) => {
  const s = text(v, label, { required, max: 200 });
  if (s && !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(s)) fail(400, `${label} is not a valid email address`);
  return s;
};
const body = req => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : fail(400, 'Invalid request'));
const find = req => (/^\d{1,15}$/.test(req.params.id) && getAgency(req.params.id)) || fail(404, 'This agency no longer exists');

const admins = () => db.prepare('SELECT id, login, agent_id, active, last_login_at FROM accounts WHERE is_admin = 1 ORDER BY id').all()
  .map(a => ({ id: a.id, login: a.login, name: repo.get('agents', a.agent_id)?.fullname || a.login, active: !!a.active, lastLoginAt: a.last_login_at }));
const view = (req, a) => ({
  id: a.id, name: a.name, subdomain: a.subdomain, email: a.email, phone: a.phone, active: a.active, createdAt: a.created_at, url: agencyOrigin(req, a),
  counts: runAs(a, '', () => ({ agents: db.prepare('SELECT count(*) n FROM accounts WHERE active = 1').get().n, landlords: repo.count('landlords'), properties: repo.count('properties'), tenancies: repo.count('tenancies') })),
});

export const platformApp = express.Router();
platformApp.get('/', (req, res) => res.redirect('/admin'));
const r = express.Router();
platformApp.use('/api/platform', express.json({ limit: '20kb' }), r);

r.get('/me', (req, res) => res.json({ signedIn: !!sessionOf(req) }));
r.post('/login', async (req, res) => {
  const c = credentials() || fail(503, "Platform sign-in hasn't been set up yet"), b = body(req), key = 'platform';
  if (tooManyTries(key)) fail(429, 'Too many wrong passwords. Try again in 15 minutes');
  const ok = [crypto.timingSafeEqual(sha(b.username), sha(c.username)), await checkPassword(b.password, c.hash)].every(Boolean);
  countTry(key, ok);
  if (!ok) fail(401, 'Wrong username or password');
  const token = crypto.randomBytes(32).toString('base64url');
  platformDb.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  platformDb.prepare('INSERT INTO sessions (token, expires_at) VALUES (?, ?)').run(tokenHash(token), Date.now() + HOURS * 3600e3);
  res.setHeader('set-cookie', cookie(req, COOKIE, token, HOURS * 3600));
  res.json({ signedIn: true });
});
r.post('/logout', (req, res) => {
  const s = sessionOf(req); if (s) platformDb.prepare('DELETE FROM sessions WHERE token = ?').run(s.token);
  res.setHeader('set-cookie', cookie(req, COOKIE, '', 0)); res.json({ signedIn: false });
});

// ---- everything below needs the platform admin ----
r.use((req, res, next) => (sessionOf(req) ? next() : res.status(401).json({ error: 'not signed in' })));

r.get('/agencies', (req, res) => res.json(listAgencies().map(a => view(req, a))));
r.post('/agencies', async (req, res) => {
  const b = body(req), password = randomPassword();
  const admin = { name: text(b.adminName, "The admin's name", { required: true }), email: email(b.adminEmail, "The admin's email", true), password };
  const a = await createAgency({ subdomain: checkSubdomain(b.subdomain), name: text(b.name, 'Agency name', { required: true }), email: email(b.email, 'Contact email') || admin.email, phone: text(b.phone, 'Phone', { max: 30 }), admin });
  res.status(201).json({ agency: view(req, a), login: admin.email, password }); // the password is only ever shown here
});
r.put('/agencies/:id', (req, res) => {
  const a = find(req), b = body(req), patch = {};
  if ('name' in b) patch.name = text(b.name, 'Agency name', { required: true });
  if ('email' in b) patch.email = email(b.email, 'Contact email');
  if ('phone' in b) patch.phone = text(b.phone, 'Phone', { max: 30 });
  if ('subdomain' in b) patch.subdomain = text(b.subdomain, 'Subdomain', { required: true });
  if ('active' in b) patch.active = typeof b.active === 'boolean' ? b.active : fail(400, 'Active must be true or false');
  if (!Object.keys(patch).length) fail(400, 'Nothing to change');
  res.json(view(req, updateAgency(a.id, patch)));
});
r.delete('/agencies/:id', (req, res) => {
  const a = find(req);
  if (body(req).subdomain !== a.subdomain) fail(400, `Type “${a.subdomain}” to confirm`);
  deleteAgency(a.id); res.json({ ok: true });
});
r.get('/agencies/:id/admins', (req, res) => res.json(runAs(find(req), '', admins)));
r.post('/agencies/:id/admins/:accountId/password', async (req, res) => {
  const password = randomPassword();
  const login = await runAs(find(req), '', async () => {
    const x = admins().find(x => String(x.id) === req.params.accountId) || fail(404, 'This admin no longer exists');
    if (!x.active) fail(409, 'This admin account is switched off');
    await setPassword(x.id, password); endSessions(x.login);
    return x.login;
  });
  res.json({ login, password });
});

platformApp.use((req, res) => res.status(404).json({ error: 'not found' }));
platformApp.use((err, req, res, next) => {
  if (!err.status) console.error('platform:', err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong. Please try again.' });
});
