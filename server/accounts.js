// Agent accounts of one agency. Everyone in an agency shares its landlords, tenants and properties; admins also manage accounts.
// An account signs in as a row of `agents` (name, email, job role), which other records refer to.
import { agency, db, repo } from './db.js';
import { checkPassword, countTry, hashPassword, tooManyTries } from './passwords.js';

const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
export const accountByLogin = login => db.prepare('SELECT * FROM accounts WHERE login = ?').get(String(login ?? '').trim());
export const endSessions = (login, keepToken = '') => db.prepare("DELETE FROM sessions WHERE role = 'agent' AND email = ? COLLATE NOCASE AND token <> ?").run(login, keepToken);

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
export const accountOf = agentId => db.prepare('SELECT * FROM accounts WHERE agent_id = ?').get(agentId);

export function insertAccount({ login, hash, isAdmin = false, agentId }) {
  if (accountByLogin(login)) fail(409, `Someone else already signs in as ${login.trim()}`);
  const { lastInsertRowid } = db.prepare('INSERT INTO accounts (login, password, is_admin, agent_id, created_at) VALUES (?, ?, ?, ?, ?)').run(login.trim(), hash, isAdmin ? 1 : 0, agentId, new Date().toISOString());
  return Number(lastInsertRowid);
}
export const addAccount = async ({ password, ...a }) => insertAccount({ ...a, hash: await hashPassword(password) });

// An agency always keeps one admin who can sign in
function needsAnotherAdmin(a) {
  if (a.is_admin && a.active && !db.prepare('SELECT 1 FROM accounts WHERE is_admin = 1 AND active = 1 AND id <> ?').get(a.id)) fail(409, 'This is the only admin who can sign in. Make someone else an admin first');
}
export function setAccess(a, { isAdmin = !!a.is_admin, active = !!a.active }, user) {
  if (!active && a.id === user?.accountId) fail(409, 'You cannot turn off your own access');
  if (!isAdmin || !active) needsAnotherAdmin(a);
  db.prepare('UPDATE accounts SET is_admin = ?, active = ? WHERE id = ?').run(isAdmin ? 1 : 0, active ? 1 : 0, a.id);
  if (!active) endSessions(a.login);
}
// Called when an agent's row is changed or deleted, whichever way that happens (crud.js)
export function agentEmailChanged(agentId, email) {
  const a = accountOf(agentId);
  if (a?.login.includes('@') && email) changeLogin(a, email); // a username stays
}
// The person stays signed in under the new name
export function changeLogin(a, login) {
  if (a.login === login) return;
  const other = accountByLogin(login); if (other && other.id !== a.id) fail(409, `Someone else already signs in as ${login}`);
  db.prepare('UPDATE accounts SET login = ? WHERE id = ?').run(login, a.id);
  db.prepare("UPDATE sessions SET email = ? WHERE role = 'agent' AND email = ? COLLATE NOCASE").run(login, a.login);
}
export function agentRemoved(agentId, user) {
  const a = accountOf(agentId); if (!a) return;
  if (a.id === user?.accountId) fail(409, 'You cannot delete your own user');
  needsAnotherAdmin(a); endSessions(a.login); db.prepare('DELETE FROM accounts WHERE id = ?').run(a.id);
}
export async function setPassword(id, password) { db.prepare('UPDATE accounts SET password = ? WHERE id = ?').run(await hashPassword(password), id); }

// -> the account, or an error message
export async function signIn(login, password) {
  const key = `${agency().id}:${String(login ?? '').trim().toLowerCase().slice(0, 200)}`;
  if (tooManyTries(key)) return { status: 429, error: 'Too many wrong passwords. Try again in 15 minutes' };
  const a = accountByLogin(login), ok = await checkPassword(password, a?.password);
  countTry(key, ok);
  if (!ok || !a.active) return { status: 401, error: 'Wrong username or password' };
  db.prepare('UPDATE accounts SET last_login_at = ? WHERE id = ?').run(new Date().toISOString(), a.id);
  return { account: a };
}

export function agentUser(login) {
  const a = accountByLogin(login), row = a?.active && repo.get('agents', a.agent_id);
  if (!row) return null;
  const name = clean(row.fullname);
  return { role: 'agent', id: +(row.user_id || row.id), agentId: row.id, accountId: a.id, isAdmin: !!a.is_admin, name, firstName: name.split(' ')[0], email: row.email || a.login, login: a.login, company: repo.kvGet('company')?.name || agency().name };
}
