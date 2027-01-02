// Forgotten passwords of agents use the same links (their passwords are in accounts.js).
// Email and password sign-in for tenants and landlords, next to social login (oauth.js). A password belongs to an email
// address, not to a record: what someone sees still depends on the records with that address (userFor in auth.js).
// It can only be chosen through a link sent to the address, which proves it is theirs. The same link replaces a forgotten one.
import crypto from 'node:crypto';
import { agency, db } from '../core/db.js';
import { checkPassword, countTry, hashPassword, passwordProblem, tooManyTries } from '../core/passwords.js';
import { isEmail } from '../core/validate.js';
import { gmailStatus, sendGmail } from '../email/gmail.js';
import { passwordLinkMessage } from '../email/messages.js';
import { accountByLogin, agentUser, changeOwnPassword, endSessions } from './accounts.js';
import { createSession, sessionCookie, userFor } from './auth.js';

export const LINK_MINUTES = 60;
const MAX_LINKS = 3; // per address within that time, so nobody can fill someone's inbox
const PEOPLE = ['tenant', 'landlord'];
const clean = email =>
  String(email ?? '')
    .trim()
    .toLowerCase()
    .slice(0, 200);
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const triesKey = email => `${agency().id}:person:${email}`;

// -> { user, email } or an error message
export async function personSignIn(role, email, password) {
  email = clean(email);
  const key = triesKey(email);
  if (tooManyTries(key))
    return { status: 429, error: 'Too many wrong passwords. Try again in 15 minutes, or choose a new password' };
  const ok = await checkPassword(
    password,
    db.prepare('SELECT password FROM logins WHERE email = ?').get(email)?.password,
  );
  countTry(key, ok);
  if (!ok)
    return { status: 401, error: "Wrong email or password. If you haven't chosen a password yet, use the link below" };
  const user = userFor(role, email);
  if (!user) return { status: 403, error: `We couldn't find a ${role} account for that email address` };
  return { user, email };
}

const personRole = (role, email) => [role, ...PEOPLE].find(r => userFor(r, email)); // someone may have picked the wrong one of the two

// An agent types their username or email -> the name they sign in with, if they can sign in and have an address to write to
function agentLogin(typed) {
  const row =
    accountByLogin(typed) ||
    db
      .prepare(
        "SELECT a.* FROM accounts a JOIN agents g ON g.id = a.agent_id WHERE lower(json_extract(g.data, '$.email')) = ?",
      )
      .get(typed);
  return row && isEmail(agentUser(row.login)?.email) ? row.login : null;
}

async function savePassword(link, password, user) {
  if (link.role === 'agent') {
    const a = accountByLogin(link.email);
    await changeOwnPassword(a, password, user);
    endSessions(a.login);
    countTry(`${agency().id}:${a.login.toLowerCase()}`, true);
    return;
  }
  db.prepare(
    'INSERT INTO logins (email, password, changed_at) VALUES (?, ?, ?) ON CONFLICT (email) DO UPDATE SET password = excluded.password, changed_at = excluded.changed_at',
  ).run(link.email, await hashPassword(password), new Date().toISOString());
  db.prepare("DELETE FROM sessions WHERE role IN ('tenant', 'landlord') AND lower(email) = ?").run(link.email); // signed out everywhere else
  countTry(triesKey(link.email), true);
}

export function loginRoutes(app) {
  // The answer is the same whether or not the address is known, so it doesn't reveal who is a tenant here
  app.post('/api/auth/password-link', (req, res) => {
    const { role } = req.body || {},
      email = clean(req.body?.email);
    if (role !== 'agent' && !PEOPLE.includes(role))
      return res.status(400).json({ error: 'role must be agent, tenant or landlord' });
    if (role === 'agent' ? !email : !isEmail(email)) return res.status(400).json({ error: 'Email is not valid' });
    if (!gmailStatus().ready)
      return res.status(503).json({ error: "We can't send emails at the moment. Please contact your letting agent" });
    res.json({ ok: true });
    db.prepare('DELETE FROM password_links WHERE expires_at < ?').run(Date.now());
    const as = role === 'agent' ? 'agent' : personRole(role, email),
      name = role === 'agent' ? agentLogin(email) : email;
    if (
      !as ||
      !name ||
      db.prepare('SELECT count(*) n FROM password_links WHERE email = ? AND role = ?').get(name, as).n >= MAX_LINKS
    )
      return;
    const token = crypto.randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO password_links (token, role, email, expires_at) VALUES (?, ?, ?, ?)').run(
      hash(token),
      as,
      name,
      Date.now() + LINK_MINUTES * 60e3,
    );
    sendGmail(passwordLinkMessage(userFor(as, name), token, LINK_MINUTES)).then(r => {
      if (r.status === 'failed') console.error('password link email failed:', r.error);
    });
  });

  app.post('/api/auth/set-password', async (req, res) => {
    const { token, password } = req.body || {},
      gone = () =>
        res
          .status(410)
          .json({ error: 'This link has expired or was already used. Ask for a new one on the sign-in page' });
    const find = () =>
      db.prepare('SELECT * FROM password_links WHERE token = ? AND expires_at > ?').get(hash(token), Date.now());
    if (!find()) return gone();
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ error: problem });
    const link = db
        .prepare('DELETE FROM password_links WHERE token = ? AND expires_at > ? RETURNING *')
        .get(hash(token), Date.now()),
      user = link && userFor(link.role, link.email);
    if (!user) return gone();
    await savePassword(link, password, user);
    db.prepare('DELETE FROM password_links WHERE email = ? AND (role = ?) = (? = ?)').run(
      link.email,
      'agent',
      link.role,
      'agent',
    );
    res.setHeader(
      'set-cookie',
      sessionCookie(req, createSession({ role: link.role, email: link.email, provider: 'password' })),
    );
    res.json({ role: link.role, user: userFor(link.role, link.email) });
  });
}
