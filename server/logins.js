// Email and password sign-in for tenants and landlords, next to social login (oauth.js). A password belongs to an email
// address, not to a record: what someone sees still depends on the records with that address (userFor in auth.js).
// It can only be chosen through a link sent to the address, which proves it is theirs. The same link replaces a forgotten one.
import crypto from 'node:crypto';
import { agency, db } from './db.js';
import { createSession, sessionCookie, userFor } from './auth.js';
import { isEmail } from './crud.js';
import { gmailStatus, sendGmail } from './gmail.js';
import { passwordLinkMessage } from './mail.js';
import { checkPassword, countTry, hashPassword, passwordProblem, tooManyTries } from './passwords.js';

export const LINK_MINUTES = 60;
const MAX_LINKS = 3; // per address within that time, so nobody can fill someone's inbox
const PEOPLE = ['tenant', 'landlord'];
const clean = email => String(email ?? '').trim().toLowerCase().slice(0, 200);
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const triesKey = email => `${agency().id}:person:${email}`;

// -> { user, email } or an error message
export async function personSignIn(role, email, password) {
  email = clean(email); const key = triesKey(email);
  if (tooManyTries(key)) return { status: 429, error: 'Too many wrong passwords. Try again in 15 minutes, or choose a new password' };
  const ok = await checkPassword(password, db.prepare('SELECT password FROM logins WHERE email = ?').get(email)?.password);
  countTry(key, ok);
  if (!ok) return { status: 401, error: "Wrong email or password. If you haven't chosen a password yet, use the link below" };
  const user = userFor(role, email);
  if (!user) return { status: 403, error: `We couldn't find a ${role} account for that email address` };
  return { user, email };
}

export function loginRoutes(app) {
  // The answer is the same whether or not the address is known, so it doesn't reveal who is a tenant here
  app.post('/api/auth/password-link', (req, res) => {
    const { role } = req.body || {}, email = clean(req.body?.email);
    if (!PEOPLE.includes(role)) return res.status(400).json({ error: 'role must be tenant or landlord' });
    if (!isEmail(email)) return res.status(400).json({ error: 'Email is not valid' });
    if (!gmailStatus().ready) return res.status(503).json({ error: "We can't send emails at the moment. Please contact your letting agent" });
    res.json({ ok: true });
    db.prepare('DELETE FROM password_links WHERE expires_at < ?').run(Date.now());
    const as = [role, ...PEOPLE].find(r => userFor(r, email)); // someone may have picked the wrong one of the two
    if (!as || db.prepare('SELECT count(*) n FROM password_links WHERE email = ?').get(email).n >= MAX_LINKS) return;
    const token = crypto.randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO password_links (token, role, email, expires_at) VALUES (?, ?, ?, ?)').run(hash(token), as, email, Date.now() + LINK_MINUTES * 60e3);
    sendGmail(passwordLinkMessage(userFor(as, email), token, LINK_MINUTES)).then(r => { if (r.status === 'failed') console.error('password link email failed:', r.error); });
  });

  app.post('/api/auth/set-password', async (req, res) => {
    const { token, password } = req.body || {}, gone = () => res.status(410).json({ error: 'This link has expired or was already used. Ask for a new one on the sign-in page' });
    const find = () => db.prepare('SELECT * FROM password_links WHERE token = ? AND expires_at > ?').get(hash(token), Date.now());
    if (!find()) return gone();
    const problem = passwordProblem(password); if (problem) return res.status(400).json({ error: problem });
    const stored = await hashPassword(password), link = find(), user = link && userFor(link.role, link.email); // again: it may have been used meanwhile
    if (!user) return gone();
    db.prepare('INSERT INTO logins (email, password, changed_at) VALUES (?, ?, ?) ON CONFLICT (email) DO UPDATE SET password = excluded.password, changed_at = excluded.changed_at').run(link.email, stored, new Date().toISOString());
    db.prepare('DELETE FROM password_links WHERE email = ?').run(link.email);
    db.prepare("DELETE FROM sessions WHERE role IN ('tenant', 'landlord') AND lower(email) = ?").run(link.email); // signed out everywhere else
    countTry(triesKey(link.email), true);
    res.setHeader('set-cookie', sessionCookie(req, createSession({ role: link.role, email: link.email, provider: 'password' })));
    res.json({ role: link.role, user });
  });
}
