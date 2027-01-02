// Agency admin (<agency>/admin): who can sign in, and as what. Who may change whom is decided in accounts.js. A person is a row of `agents`, plus an account if they can sign in.
import { saveBranding, saveDetails } from '../agency/branding.js';
import { recent } from '../core/audit.js';
import { db, repo } from '../core/db.js';
import { fail, tx } from '../core/http.js';
import { hashPassword, passwordProblem, randomPassword } from '../core/passwords.js';
import { create, remove, update } from '../records/index.js';
import { accountOf, changeLogin, insertAccount, levelOf, LEVELS, resetPassword, setAccess } from './accounts.js';

const person = row => {
  const a = accountOf(row.id);
  return {
    id: row.id,
    name: (row.fullname || '').replace(/\s+/g, ' ').trim(),
    email: row.email || '',
    jobRole: row.job_role || '',
    hasAccount: !!a,
    login: a?.login ?? null,
    level: levelOf(a),
    active: !!a?.active,
    mustChangePassword: !!a?.must_change,
    lastLoginAt: a?.last_login_at ?? null,
  };
};
const find = req =>
  (/^\d{1,15}$/.test(req.params.id) && repo.get('agents', req.params.id)) || fail(404, 'This person no longer exists');
const account = row => accountOf(row.id) || fail(409, 'This person has no access yet');
const body = req => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});
const text = (v, label, required) => {
  const s = v == null ? '' : typeof v === 'string' ? v.trim() : fail(400, `${label} is not valid`);
  if (required && !s) fail(400, `${label} is required`);
  return s.length > 200 ? fail(400, `${label} is too long`) : s;
};
const username = v => {
  const s = text(v, 'Username', true);
  return /^[^\s]{3,}$/.test(s) ? s : fail(400, 'The username needs at least 3 characters and no spaces');
};
const level = v => (v == null ? 'agent' : LEVELS.includes(v) ? v : fail(400, 'Role is not valid'));
const details = b => ({
  ...('name' in b && { fullname: text(b.name, 'Name', true) }),
  ...('email' in b && { email: text(b.email, 'Email', true) }),
  ...('jobRole' in b && { job_role: text(b.jobRole, 'Job role') || null }),
});

// Hashing is slow and asynchronous, so it happens before the transaction starts. A password made here is returned once.
const withPassword = fn => async (req, res) => {
  const chosen = body(req).password || null,
    problem = chosen && passwordProblem(chosen);
  if (problem) fail(400, problem);
  const password = chosen || randomPassword(),
    hash = await hashPassword(password);
  tx((q, ctx) => ({ person: person(fn(q, hash, ctx)), ...(!chosen && { password }) }))(req, res);
};

export function adminRoutes(app) {
  const adminOnly = (req, res, next) =>
    req.user.isAdmin ? next() : res.status(403).json({ error: 'Only an agency admin can do this' });
  app.use('/api/admin', adminOnly);
  app.use('/api/agents', (req, res, next) =>
    ['GET', 'HEAD'].includes(req.method) ? next() : adminOnly(req, res, next),
  );

  app.get('/api/admin/people', (req, res) => {
    const tenants = db
      .prepare(
        `SELECT count(DISTINCT lower(json_extract(j.value, '$.email'))) n FROM tenancies t, json_each(t.data, '$.detail.tenants') j`,
      )
      .get().n;
    res.json({
      me: req.user.agentId,
      isSuper: req.user.isSuper,
      people: repo
        .all('agents')
        .map(person)
        .sort((a, b) => b.active - a.active || a.name.localeCompare(b.name)),
      counts: {
        landlords: repo.count('landlords'),
        properties: repo.count('properties'),
        tenancies: repo.count('tenancies'),
        tenants,
      },
    });
  });
  app.get('/api/admin/log', (req, res) => res.json(recent()));
  const superOnly = save =>
    tx((req, ctx) =>
      ctx.user.isSuper ? save(req.body, ctx.user) : fail(403, 'Only a super admin of the agency can do this'),
    );
  app.put('/api/admin/branding', superOnly(saveBranding));
  app.put('/api/admin/site-details', superOnly(saveDetails));
  app.post(
    '/api/admin/people',
    withPassword((req, hash, ctx) => {
      const b = body(req),
        role = level(b.level);
      const row = create(
        'agents',
        {
          fullname: text(b.name, 'Name', true),
          email: text(b.email, 'Email', true),
          job_role: text(b.jobRole, 'Job role') || null,
          can_edit_company: role !== 'agent',
        },
        ctx,
      );
      insertAccount({ login: row.email, hash, level: role, agentId: row.id, mustChange: true, by: ctx.user });
      return row;
    }),
  );
  app.put(
    '/api/admin/people/:id',
    tx((req, ctx) => {
      let row = find(req);
      const b = body(req),
        a = accountOf(row.id),
        change = details(b);
      if ('level' in b || typeof b.active === 'boolean') {
        setAccess(
          a || fail(409, 'This person has no access yet'),
          {
            ...('level' in b && { level: level(b.level) }),
            ...(typeof b.active === 'boolean' && { active: b.active }),
          },
          ctx.user,
        );
        if ('level' in b) change.can_edit_company = b.level !== 'agent' && b.level != null;
      }
      if (Object.keys(change).length) row = update('agents', row.id, change, ctx);
      if ('login' in b) changeLogin(account(row), username(b.login), ctx.user); // after the email, which can change it too
      return { person: person(row) };
    }),
  );
  app.post(
    '/api/admin/people/:id/access',
    withPassword((req, hash, ctx) => {
      // for someone who is listed but can't sign in yet
      const row = find(req),
        role = level(body(req).level);
      if (accountOf(row.id)) fail(409, 'This person already has access');
      if (!row.email) fail(400, 'Add an email address for this person first');
      insertAccount({ login: row.email, hash, level: role, agentId: row.id, mustChange: true, by: ctx.user });
      return repo.update('agents', row.id, { can_edit_company: role !== 'agent' });
    }),
  );
  app.post(
    '/api/admin/people/:id/password',
    withPassword((req, hash, ctx) => {
      const row = find(req),
        a = account(row);
      if (a.id === ctx.user.accountId) fail(409, 'Use “Change password” for your own account');
      resetPassword(a, hash, ctx.user);
      return row;
    }),
  );
  app.delete(
    '/api/admin/people/:id',
    tx((req, ctx) => remove('agents', find(req).id, ctx)),
  );
}
