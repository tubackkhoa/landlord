// Agent accounts of one agency. Everyone in an agency shares its landlords, tenants and properties; admins also manage the
// agents' accounts, and super admins choose the admins and super admins. The platform's super admin can step in (platform/routes.js).
// An account signs in as a row of `agents` (name, email, job role), which other records refer to.
import { log } from '../core/audit.js';
import { agency, db, repo } from '../core/db.js';
import { fail } from '../core/http.js';
import { checkPassword, countTry, hashPassword, MIN_LENGTH, tooManyTries } from '../core/passwords.js';

const clean = s =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim();

export const accountByLogin = login =>
  db.prepare('SELECT * FROM accounts WHERE login = ?').get(String(login ?? '').trim());

export const endSessions = (login, keepToken = '') =>
  db
    .prepare("DELETE FROM sessions WHERE role = 'agent' AND email = ? COLLATE NOCASE AND token <> ?")
    .run(login, keepToken);

export const accountOf = agentId => db.prepare('SELECT * FROM accounts WHERE agent_id = ?').get(agentId);

// ---- levels ----
export const LEVELS = ['agent', 'admin', 'super'];
const TITLE = { agent: 'agent', admin: 'admin', super: 'super admin' };

export const levelOf = a => (a?.is_super ? 'super' : a?.is_admin ? 'admin' : 'agent');
const ownsAdmins = user => !!(user?.platform || user?.isSuper);
const needsSuper = user => {
  if (!ownsAdmins(user)) fail(403, 'Only a super admin of the agency can do this');
};

// Admins look after agents and themselves. Other admins' accounts are for super admins
export function mayManage(a, user) {
  if (a?.is_admin && a.id !== user?.accountId) needsSuper(user);
}

const nameOf = a => clean(repo.get('agents', a.agent_id)?.fullname) || a.login;

// `by` is who does it. A password that somebody else chose must be changed at the first sign-in (mustChange).
export function insertAccount({ login, hash, level = 'agent', agentId, mustChange = false, by }) {
  const isAdmin = level !== 'agent';
  if (isAdmin) needsSuper(by);
  if (accountByLogin(login)) fail(409, `Someone else already signs in as ${login.trim()}`);
  const { lastInsertRowid } = db
    .prepare(
      'INSERT INTO accounts (login, password, is_admin, is_super, agent_id, must_change, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      login.trim(),
      hash,
      isAdmin ? 1 : 0,
      level === 'super' ? 1 : 0,
      agentId,
      mustChange ? 1 : 0,
      new Date().toISOString(),
    );
  log(by, 'gave access to', nameOf(accountOf(agentId)), { detail: `as ${TITLE[level]}`, admin: isAdmin });
  return Number(lastInsertRowid);
}

export const addAccount = async ({ password, ...a }) => insertAccount({ ...a, hash: await hashPassword(password) });

// An agency always keeps one super admin who can sign in
function needsAnotherSuper(a) {
  if (
    a.is_super &&
    a.active &&
    !db.prepare('SELECT 1 FROM accounts WHERE is_super = 1 AND active = 1 AND id <> ?').get(a.id)
  )
    fail(409, 'This is the only super admin who can sign in. Make someone else a super admin first');
}

export function setAccess(a, { level = levelOf(a), active = !!a.active }, user) {
  mayManage(a, user);
  const was = levelOf(a),
    isAdmin = level !== 'agent';
  if (level !== was) needsSuper(user);
  if (!active && a.id === user?.accountId) fail(409, 'You cannot turn off your own access');
  if (level !== 'super' || !active) needsAnotherSuper(a);
  db.prepare('UPDATE accounts SET is_admin = ?, is_super = ?, active = ? WHERE id = ?').run(
    isAdmin ? 1 : 0,
    level === 'super' ? 1 : 0,
    active ? 1 : 0,
    a.id,
  );
  if (!active) endSessions(a.login);
  const about = { admin: !!a.is_admin || isAdmin },
    name = nameOf(a);
  if (level !== was)
    log(user, 'changed the role of', name, { ...about, detail: `from ${TITLE[was]} to ${TITLE[level]}` });
  if (active !== !!a.active) log(user, active ? 'turned on access for' : 'turned off access for', name, about);
}

// Someone else sets the password: signed out everywhere, and it has to be changed at the next sign-in
export function resetPassword(a, hash, user) {
  mayManage(a, user);
  db.prepare('UPDATE accounts SET password = ?, must_change = 1 WHERE id = ?').run(hash, a.id);
  endSessions(a.login);
  log(user, 'reset the password of', nameOf(a), { admin: !!a.is_admin });
}

// Called when an agent's row is changed or deleted, whichever way that happens (records/rules/agents.js)
export function agentEmailChanged(agentId, email, user) {
  const a = accountOf(agentId);
  mayManage(a, user);
  if (a?.login.includes('@') && email) changeLogin(a, email, user); // a username stays
}

// The person stays signed in under the new name
export function changeLogin(a, login, user) {
  mayManage(a, user);
  if (a.login === login) return;
  const other = accountByLogin(login);
  if (other && other.id !== a.id) fail(409, `Someone else already signs in as ${login}`);
  db.prepare('UPDATE accounts SET login = ? WHERE id = ?').run(login, a.id);
  db.prepare("UPDATE sessions SET email = ? WHERE role = 'agent' AND email = ? COLLATE NOCASE").run(login, a.login);
  log(user, 'changed the sign-in name of', nameOf(a), { detail: `from ${a.login} to ${login}`, admin: !!a.is_admin });
}

export function agentRemoved(agentId, user) {
  const a = accountOf(agentId);
  if (!a) return;
  mayManage(a, user);
  if (a.id === user?.accountId) fail(409, 'You cannot delete your own user');
  needsAnotherSuper(a);
  endSessions(a.login);
  db.prepare('DELETE FROM accounts WHERE id = ?').run(a.id);
  log(user, 'deleted the account of', nameOf(a), { admin: !!a.is_admin });
}

export async function changeOwnPassword(a, password, user) {
  db.prepare('UPDATE accounts SET password = ?, must_change = 0 WHERE id = ?').run(await hashPassword(password), a.id);
  log(user, 'changed their own password', '', { admin: !!a.is_admin });
}

// -> the account, or an error message
export async function signIn(login, password) {
  const key = `${agency().id}:${String(login ?? '')
    .trim()
    .toLowerCase()
    .slice(0, 200)}`;
  if (tooManyTries(key)) return { status: 429, error: 'Too many wrong passwords. Try again in 15 minutes' };
  const a = accountByLogin(login),
    ok = await checkPassword(password, a?.password);
  countTry(key, ok);
  if (!ok || !a.active) return { status: 401, error: 'Wrong username or password' };
  // passwords from before the length rule have to be replaced too
  db.prepare('UPDATE accounts SET last_login_at = ?, must_change = max(must_change, ?) WHERE id = ?').run(
    new Date().toISOString(),
    password.length < MIN_LENGTH ? 1 : 0,
    a.id,
  );
  return { account: a };
}

export function agentUser(login) {
  const a = accountByLogin(login),
    row = a?.active && repo.get('agents', a.agent_id);
  if (!row) return null;
  const name = clean(row.fullname);
  return {
    role: 'agent',
    id: +(row.user_id || row.id),
    agentId: row.id,
    accountId: a.id,
    isAdmin: !!a.is_admin,
    isSuper: !!a.is_super,
    mustChangePassword: !!a.must_change,
    name,
    firstName: name.split(' ')[0],
    email: row.email || a.login,
    login: a.login,
    company: repo.kvGet('company')?.name || agency().name,
  };
}
