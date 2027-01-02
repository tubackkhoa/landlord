// Sessions + sign-in. Tenants and landlords use social login (oauth.js) or a password (logins.js) and are matched by
// verified email to their records; agents use their own account (accounts.js). The cookie only holds a random token.
// Sessions live in the agency's own database, so a cookie from one agency means nothing at another.
import crypto from 'node:crypto';
import { db, repo } from '../core/db.js';
import { checkPassword, passwordProblem } from '../core/passwords.js';
import { accountByLogin, agentUser, changeOwnPassword, endSessions, signIn } from './accounts.js';
import { loginRoutes, personSignIn } from './logins.js';
import { oauthRoutes } from './oauth.js';

export const ROLES = ['agent', 'tenant', 'landlord'];
const COOKIE = 'gl_session';
const DAYS = 14;

const hash = t => crypto.createHash('sha256').update(t).digest('hex');

export const parseCookies = h =>
  Object.fromEntries(
    (h || '')
      .split(';')
      .filter(c => c.includes('='))
      .map(c => {
        const i = c.indexOf('=');
        const v = c.slice(i + 1).trim();
        try {
          return [c.slice(0, i).trim(), decodeURIComponent(v)];
        } catch {
          return [c.slice(0, i).trim(), v];
        }
      }),
  );

export const cookie = (req, name, value, maxAge, path = '/') =>
  `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${req.secure ? '; Secure' : ''}`;

// Who is this? Looked up on every request, so record changes (new tenancy, deleted landlord) apply at once.
//   agent:    see agentUser in accounts.js
//   tenant:   { role, id, name, firstName, email, tenantIds, tenancyIds }  (one tenant id per tenancy, newest tenancy first)
//   landlord: { role, id, name, firstName, email, landlordIds }
export function userFor(role, email) {
  if (role === 'agent') return agentUser(email);
  email = (email || '').trim().toLowerCase();
  if (!email) return null;
  if (role === 'tenant') {
    const rows = db
      .prepare(
        `SELECT t.id tenancyId, j.value tenant FROM tenancies t, json_each(t.data, '$.detail.tenants') j
      WHERE lower(trim(json_extract(j.value, '$.email'))) = ? ORDER BY json_extract(t.data, '$.tenancy.startDate') DESC, t.id DESC`,
      )
      .all(email)
      .map(r => ({ tenancyId: r.tenancyId, ...JSON.parse(r.tenant) }));
    if (!rows.length) {
      // the tenant captured from the live tenant portal is not in the agent's tenancy list (kv 'tenant')
      const cap = repo.kvGet('tenant'),
        t = cap?.['GET /api/v2/tenant/:n'];
      if (t?.email?.trim().toLowerCase() !== email) return null;
      return {
        role,
        id: t.id,
        name: t.contactDetails.fullname,
        firstName: t.contactDetails.forename,
        email,
        tenantIds: [t.id],
        tenancyIds: [cap['GET /api/v2/tenant/:n/tenancy']?.id].filter(Boolean),
      };
    }
    const c = rows[0].contactDetails || {};
    return {
      role,
      id: rows[0].id,
      name: c.fullname || email,
      firstName: c.forename || '',
      email,
      tenantIds: rows.map(r => r.id),
      tenancyIds: rows.map(r => r.tenancyId),
    };
  }
  if (role === 'landlord') {
    const rows = db
      .prepare(`SELECT id, data FROM landlords WHERE lower(trim(json_extract(data, '$.email'))) = ? ORDER BY id`)
      .all(email)
      .map(r => ({ ...JSON.parse(r.data), id: r.id }));
    if (!rows.length) return null;
    const c = rows[0].detail?.contactDetails || {};
    return {
      role,
      id: rows[0].id,
      name: c.fullname || rows[0].name,
      firstName: c.forename || rows[0].name,
      email,
      landlordIds: rows.map(r => r.id),
    };
  }
  return null;
}

export function createSession({ role, email = null, provider = null }) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token, role, email, provider, expires_at) VALUES (?, ?, ?, ?, ?)').run(
    hash(token),
    role,
    email,
    provider,
    Date.now() + DAYS * 864e5,
  );
  return token;
}

export const sessionCookie = (req, token) => cookie(req, COOKIE, token, DAYS * 86400);

export function authMiddleware(req, res, next) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  const s =
    token && db.prepare('SELECT * FROM sessions WHERE token = ? AND expires_at > ?').get(hash(token), Date.now());
  req.user = (s && userFor(s.role, s.email)) || null;
  req.role = req.user?.role ?? null;
  next();
}

export const requireRole = role => (req, res, next) =>
  req.role === role
    ? next()
    : res
        .status(req.role ? 403 : 401)
        .json({ error: req.role ? `not available for ${req.role} accounts` : 'not signed in' });

export function authRoutes(app) {
  oauthRoutes(app);
  loginRoutes(app);
  app.get('/api/auth/me', (req, res) => res.json({ role: req.role, user: req.user }));
  app.post('/api/auth/login', async (req, res) => {
    const { role, username, password } = req.body || {};
    if (!ROLES.includes(role)) return res.status(400).json({ error: 'role must be agent, tenant or landlord' });
    if (role !== 'agent') {
      const { user, email, status, error } = await personSignIn(role, username, password);
      if (!user) return res.status(status).json({ error });
      res.setHeader('set-cookie', sessionCookie(req, createSession({ role, email, provider: 'password' })));
      return res.json({ role, user });
    }
    const { account, status, error } = await signIn(username, password);
    if (!account) return res.status(status).json({ error });
    res.setHeader(
      'set-cookie',
      sessionCookie(req, createSession({ role, email: account.login, provider: 'password' })),
    );
    res.json({ role, user: userFor(role, account.login) });
  });
  // Agents change their own password; their other sessions end
  app.post('/api/auth/password', requireRole('agent'), async (req, res) => {
    const { current, password } = req.body || {},
      a = accountByLogin(req.user.login);
    if (!(await checkPassword(current, a.password)))
      return res.status(400).json({ error: 'Your current password is wrong' });
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ error: problem });
    if (password === current)
      return res.status(400).json({ error: 'Choose a password that is different from the current one' });
    await changeOwnPassword(a, password, req.user);
    endSessions(a.login, hash(parseCookies(req.headers.cookie)[COOKIE]));
    res.json({ ok: true });
  });
  app.post('/api/auth/logout', (req, res) => {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(hash(token));
    res.setHeader('set-cookie', cookie(req, COOKIE, '', 0));
    res.json({ ok: true });
  });
}
