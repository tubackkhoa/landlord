// Platform site (smartprop.ai/admin): manages agencies. One super admin, set by PLATFORM_ADMIN_USERNAME and
// PLATFORM_ADMIN_PASSWORD_HASH (made by `npm run hash-password`). Changing the password signs out every session.
import crypto from 'node:crypto';
import express from 'express';
import {
  accountByLogin,
  accountOf,
  insertAccount,
  levelOf,
  LEVELS,
  resetPassword,
  setAccess,
} from '../auth/accounts.js';
import { cookie, parseCookies } from '../auth/auth.js';
import { log, PLATFORM, recent } from '../core/audit.js';
import { db, repo, runAs, transaction } from '../core/db.js';
import { fail } from '../core/http.js';
import { checkPassword, countTry, hashPassword, isHash, randomPassword, tooManyTries } from '../core/passwords.js';
import { create, update } from '../records/index.js';
import {
  agencyOrigin,
  checkSubdomain,
  createAgency,
  deleteAgency,
  getAgency,
  listAgencies,
  platformDb,
  updateAgency,
} from './agencies.js';

const COOKIE = 'platform_session',
  HOURS = 12;
const sha = s =>
  crypto
    .createHash('sha256')
    .update(String(s ?? ''))
    .digest();
const credentials = () => {
  const { PLATFORM_ADMIN_USERNAME: username, PLATFORM_ADMIN_PASSWORD_HASH: hash } = process.env;
  return username && isHash(hash) ? { username, hash } : null;
};

// The stored value depends on the password too, so old sessions stop working when it changes
const tokenHash = token => crypto.createHmac('sha256', sha(credentials().hash)).update(token).digest('hex');
const sessionOf = req => {
  const token = credentials() && parseCookies(req.headers.cookie)[COOKIE];
  return token
    ? platformDb
        .prepare('SELECT token FROM sessions WHERE token = ? AND expires_at > ?')
        .get(tokenHash(token), Date.now())
    : null;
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
const body = req =>
  req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : fail(400, 'Invalid request');
const find = req =>
  (/^\d{1,15}$/.test(req.params.id) && getAgency(req.params.id)) || fail(404, 'This agency no longer exists');

const admins = () =>
  db
    .prepare(
      'SELECT id, login, agent_id, active, is_admin, is_super, must_change, last_login_at FROM accounts WHERE is_admin = 1 ORDER BY is_super DESC, id',
    )
    .all()
    .map(a => ({
      id: a.id,
      login: a.login,
      name: repo.get('agents', a.agent_id)?.fullname || a.login,
      level: levelOf(a),
      active: !!a.active,
      mustChangePassword: !!a.must_change,
      lastLoginAt: a.last_login_at,
    }));
const view = (req, a) => ({
  id: a.id,
  name: a.name,
  subdomain: a.subdomain,
  email: a.email,
  phone: a.phone,
  active: a.active,
  createdAt: a.created_at,
  url: agencyOrigin(req, a),
  counts: runAs(a, '', () => ({
    agents: db.prepare('SELECT count(*) n FROM accounts WHERE active = 1').get().n,
    landlords: repo.count('landlords'),
    properties: repo.count('properties'),
    tenancies: repo.count('tenancies'),
  })),
});

export const platformApp = express.Router();
platformApp.get('/', (req, res) => res.redirect('/admin'));
const r = express.Router();
platformApp.use('/api/platform', express.json({ limit: '20kb' }), r);

r.get('/me', (req, res) => res.json({ signedIn: !!sessionOf(req) }));
r.post('/login', async (req, res) => {
  const c = credentials() || fail(503, "Platform sign-in hasn't been set up yet"),
    b = body(req),
    key = 'platform';
  if (tooManyTries(key)) fail(429, 'Too many wrong passwords. Try again in 15 minutes');
  const ok = [crypto.timingSafeEqual(sha(b.username), sha(c.username)), await checkPassword(b.password, c.hash)].every(
    Boolean,
  );
  countTry(key, ok);
  if (!ok) fail(401, 'Wrong username or password');
  const token = crypto.randomBytes(32).toString('base64url');
  platformDb.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  platformDb
    .prepare('INSERT INTO sessions (token, expires_at) VALUES (?, ?)')
    .run(tokenHash(token), Date.now() + HOURS * 3600e3);
  res.setHeader('set-cookie', cookie(req, COOKIE, token, HOURS * 3600));
  res.json({ signedIn: true });
});
r.post('/logout', (req, res) => {
  const s = sessionOf(req);
  if (s) platformDb.prepare('DELETE FROM sessions WHERE token = ?').run(s.token);
  res.setHeader('set-cookie', cookie(req, COOKIE, '', 0));
  res.json({ signedIn: false });
});

// ---- everything below needs the platform admin ----
r.use((req, res, next) => (sessionOf(req) ? next() : res.status(401).json({ error: 'not signed in' })));

r.get('/agencies', (req, res) => res.json(listAgencies().map(a => view(req, a))));
r.post('/agencies', async (req, res) => {
  const b = body(req),
    password = randomPassword();
  const admin = {
    name: text(b.adminName, "The admin's name", { required: true }),
    email: email(b.adminEmail, "The admin's email", true),
    password,
    mustChange: true,
  };
  const a = await createAgency({
    subdomain: checkSubdomain(b.subdomain),
    name: text(b.name, 'Agency name', { required: true }),
    email: email(b.email, 'Contact email') || admin.email,
    phone: text(b.phone, 'Phone', { max: 30 }),
    admin,
  });
  res.status(201).json({ agency: view(req, a), login: admin.email, password }); // the password is only ever shown here
});
r.put('/agencies/:id', (req, res) => {
  const a = find(req),
    b = body(req),
    patch = {};
  if ('name' in b) patch.name = text(b.name, 'Agency name', { required: true });
  if ('email' in b) patch.email = email(b.email, 'Contact email');
  if ('phone' in b) patch.phone = text(b.phone, 'Phone', { max: 30 });
  if ('subdomain' in b) patch.subdomain = text(b.subdomain, 'Subdomain', { required: true });
  if ('active' in b)
    patch.active = typeof b.active === 'boolean' ? b.active : fail(400, 'Active must be true or false');
  if (!Object.keys(patch).length) fail(400, 'Nothing to change');
  const n = updateAgency(a.id, patch);
  runAs(n, '', () => {
    // the agency's own company profile (used in emails) follows, unless the agency changed it itself
    const c = repo.kvGet('company'),
      follow = Object.fromEntries(
        ['name', 'registeredName', 'email', 'phone']
          .map(k => [k, k === 'registeredName' ? 'name' : k])
          .filter(([k, from]) => n[from] !== a[from] && (c?.[k] || '') === (a[from] || ''))
          .map(([k, from]) => [k, n[from]]),
      );
    if (c && Object.keys(follow).length) repo.kvSet('company', { ...c, ...follow });
    if (n.name !== a.name) log(PLATFORM, 'renamed the agency to', n.name, { admin: true });
    if (n.subdomain !== a.subdomain) log(PLATFORM, 'moved the site to', agencyOrigin(req, n), { admin: true });
    if (n.active !== a.active)
      log(PLATFORM, n.active ? 'activated the agency' : 'suspended the agency', '', { admin: true });
  });
  res.json(view(req, n));
});
r.delete('/agencies/:id', (req, res) => {
  const a = find(req);
  if (body(req).subdomain !== a.subdomain) fail(400, `Type “${a.subdomain}” to confirm`);
  deleteAgency(a.id);
  res.json({ ok: true });
});

// ---- an agency's admins. The agency chooses them itself; this is for when it can't (nobody left who can sign in, a bad admin). Its other agents, and its data, stay private to the agency ----
const ctx = { user: PLATFORM };
const inAgency = (req, fn) => runAs(find(req), '', () => transaction(fn));
const adminAccount = req =>
  admins().find(x => String(x.id) === req.params.accountId) || fail(404, 'This admin no longer exists');
const adminList = () => ({ admins: admins(), log: recent({ adminOnly: true }) });
const setAdmin = (a, access) => {
  setAccess(a, access, PLATFORM);
  if ('level' in access && repo.get('agents', a.agent_id))
    update('agents', a.agent_id, { can_edit_company: access.level !== 'agent' }, ctx);
};

r.get('/agencies/:id/admins', (req, res) => res.json(runAs(find(req), '', adminList)));
r.post('/agencies/:id/admins', async (req, res) => {
  const b = body(req),
    name = text(b.name, 'Full name', { required: true }),
    mail = email(b.email, 'Email', true),
    password = randomPassword(),
    hash = await hashPassword(password);
  res.status(201).json(
    inAgency(req, () => {
      let row = repo.all('agents').find(a => (a.email || '').toLowerCase() === mail.toLowerCase());
      const a = row ? accountOf(row.id) : accountByLogin(mail);
      if (a?.is_super && a.active) fail(409, `${mail} is already a super admin`);
      if (a) {
        setAdmin(a, { level: 'super', active: true });
        return { login: a.login, existing: true };
      } // keeps their password
      row = row
        ? update('agents', row.id, { can_edit_company: true }, ctx)
        : create('agents', { fullname: name, email: mail, can_edit_company: true }, ctx);
      insertAccount({ login: mail, hash, level: 'super', agentId: row.id, mustChange: true, by: PLATFORM });
      return { login: mail, password };
    }),
  );
});
r.put('/agencies/:id/admins/:accountId', (req, res) => {
  const b = body(req),
    access = {};
  if ('active' in b)
    access.active = typeof b.active === 'boolean' ? b.active : fail(400, 'active must be true or false');
  if ('level' in b) access.level = LEVELS.includes(b.level) ? b.level : fail(400, 'Role is not valid');
  if (!Object.keys(access).length) fail(400, 'Nothing to change');
  res.json(
    inAgency(req, () => {
      setAdmin(accountByLogin(adminAccount(req).login), access);
      return adminList();
    }),
  );
});
r.post('/agencies/:id/admins/:accountId/password', async (req, res) => {
  const password = randomPassword(),
    hash = await hashPassword(password);
  res.json(
    inAgency(req, () => {
      const x = adminAccount(req);
      if (!x.active) fail(409, 'Turn on this account first');
      resetPassword(accountByLogin(x.login), hash, PLATFORM);
      return { login: x.login, password };
    }),
  );
});

platformApp.use((req, res) => res.status(404).json({ error: 'not found' }));
platformApp.use((err, req, res, _next) => {
  if (!err.status) console.error('platform:', err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong. Please try again.' });
});
