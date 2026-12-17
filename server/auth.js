// Role-based session (agent | tenant | landlord) kept in a cookie, like the original's separate login pools.
import { repo } from './db.js';

export const ROLES = ['agent', 'tenant', 'landlord'];
const parseCookies = h => Object.fromEntries((h || '').split(';').filter(Boolean).map(c => c.trim().split('=').map(decodeURIComponent)));

// The demo user of each role comes from the data captured for that account type
export function userFor(role) {
  if (role === 'agent') { const s = repo.kvGet('session'); return s && { id: +s.user.id, name: s.user.fullname.replace(/\s+/g, ' '), firstName: s.user.forename.trim(), email: s.user.email, company: s.company?.name }; }
  if (role === 'tenant') { const t = repo.kvGet('tenant')?.['GET /api/v2/tenant/:n']; return t && { id: t.id, name: t.contactDetails.fullname, firstName: t.contactDetails.forename, email: t.email }; }
  if (role === 'landlord') { const l = repo.kvGet('landlord')?.me; return l && { id: l.id, name: l.name, firstName: l.firstName, email: l.email }; }
}

export function authMiddleware(req, res, next) {
  const role = parseCookies(req.headers.cookie).gl_role;
  req.role = ROLES.includes(role) ? role : null;
  next();
}

export const requireRole = role => (req, res, next) =>
  req.role === role ? next() : res.status(req.role ? 403 : 401).json({ error: req.role ? `not available for ${req.role} accounts` : 'not signed in' });

export function authRoutes(app) {
  app.get('/api/auth/me', (req, res) => res.json(req.role ? { role: req.role, user: userFor(req.role) } : { role: null }));
  app.post('/api/auth/login', (req, res) => {
    const { role } = req.body || {};
    if (!ROLES.includes(role)) return res.status(400).json({ error: 'role must be agent, tenant or landlord' });
    if (!userFor(role)) return res.status(404).json({ error: `no ${role} account available yet` });
    res.setHeader('set-cookie', `gl_role=${role}; Path=/; HttpOnly; SameSite=Lax`);
    res.json({ role, user: userFor(role) });
  });
  app.post('/api/auth/logout', (req, res) => { res.setHeader('set-cookie', 'gl_role=; Path=/; Max-Age=0'); res.json({ ok: true }); });
}
