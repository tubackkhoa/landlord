// Agent accounts of one agency. Everyone in an agency shares its landlords, tenants and properties; admins also manage accounts.
// An account signs in as a row of `agents` (name, email, job role), which other records refer to.
import { agency, db, repo } from './db.js';
import { checkPassword, countTry, hashPassword, tooManyTries } from './passwords.js';

const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
export const accountByLogin = login => db.prepare('SELECT * FROM accounts WHERE login = ?').get(String(login ?? '').trim());
export const endSessions = (login, keepToken = '') => db.prepare("DELETE FROM sessions WHERE role = 'agent' AND email = ? COLLATE NOCASE AND token <> ?").run(login, keepToken);

export async function addAccount({ login, password, isAdmin = false, agentId }) {
  const hash = await hashPassword(password);
  const { lastInsertRowid } = db.prepare('INSERT INTO accounts (login, password, is_admin, agent_id, created_at) VALUES (?, ?, ?, ?, ?)').run(login.trim(), hash, isAdmin ? 1 : 0, agentId, new Date().toISOString());
  return Number(lastInsertRowid);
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
