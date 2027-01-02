// The platform's own database: which agencies exist, and the platform admin's sessions.
import path from 'node:path';
import fs from 'node:fs';
import { addAccount } from '../auth/accounts.js';
import { PLATFORM } from '../core/audit.js';
import { agencyFile, closeAgency, DATA_DIR, db, openDatabase, repo, runAs } from '../core/db.js';
import { fail } from '../core/http.js';

export const DOMAIN = (process.env.PLATFORM_DOMAIN || 'localhost').toLowerCase();

export const platformDb = openDatabase(
  path.join(DATA_DIR, 'platform.db'),
  `
CREATE TABLE IF NOT EXISTS agencies (id INTEGER PRIMARY KEY AUTOINCREMENT, subdomain TEXT NOT NULL UNIQUE, name TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', logo TEXT,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);`,
);

// Names the platform uses itself, or that people would take for an official address
const RESERVED = [
  'www',
  'admin',
  'api',
  'app',
  'auth',
  'login',
  'land',
  'mail',
  'smtp',
  'imap',
  'pop',
  'ftp',
  'ns1',
  'ns2',
  'mx',
  'static',
  'assets',
  'cdn',
  'status',
  'support',
  'help',
  'billing',
  'platform',
  'root',
  'test',
  'staging',
  'dev',
];

export function checkSubdomain(value, ownId = 0) {
  const s = String(value ?? '')
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(s) || s.startsWith('xn--'))
    fail(
      400,
      'The subdomain can have up to 40 letters, numbers and hyphens, and must start and end with a letter or number',
    );
  if (RESERVED.includes(s)) fail(409, `“${s}” is reserved. Choose another subdomain`);
  const taken = bySubdomain(s);
  if (taken && taken.id !== ownId) fail(409, `“${s}” is already used by ${taken.name}`);
  return s;
}
const row = a => a && { ...a, active: !!a.active };

export const listAgencies = () =>
  platformDb.prepare('SELECT * FROM agencies ORDER BY name COLLATE NOCASE').all().map(row);

export const getAgency = id => row(platformDb.prepare('SELECT * FROM agencies WHERE id = ?').get(+id));

export const bySubdomain = s => row(platformDb.prepare('SELECT * FROM agencies WHERE subdomain = ?').get(s));

// Host header -> { kind: 'platform' } | { kind: 'agency', agency } | { kind: 'unknown' }
export function siteFor(host) {
  const h = String(host || '')
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/\.$/, '');
  if (h === DOMAIN) return { kind: 'platform' };
  const sub = h.endsWith('.' + DOMAIN) ? h.slice(0, -DOMAIN.length - 1) : null;
  const a = sub && bySubdomain(sub);
  return a?.active ? { kind: 'agency', agency: a } : { kind: 'unknown' };
}

export const agencyOrigin = (req, a) => {
  const port = String(req.headers.host || '').match(/:\d+$/)?.[0] || '';
  return `${req.protocol}://${a.subdomain}.${DOMAIN}${port}`;
};

// Everything a new agency starts with: its company profile and one admin. No other agency's data is copied.
function prepare(a) {
  const address = { line1: '', line2: '', line3: '', postcode: '', country: null };
  repo.kvSet('company', {
    id: a.id,
    name: a.name,
    registeredName: a.name,
    email: a.email,
    phone: a.phone,
    address,
    bankAccount: { accountName: '', accountNumber: '', accountSortCode: '' },
    tenancyContactEmail: null,
  });
  repo.kvSet('integration', []);
  repo.kvSet('landlord_products', []);
}

export async function createAgency({ subdomain, name, email, phone = '', logo = null, admin }) {
  const sub = checkSubdomain(subdomain);
  const { lastInsertRowid } = platformDb
    .prepare(
      'INSERT INTO agencies (subdomain, name, email, phone, logo, active, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
    )
    .run(sub, name, email, phone, logo, new Date().toISOString());
  const id = Number(lastInsertRowid),
    a = getAgency(id); // stays inactive (not found) until it is complete
  try {
    if (fs.existsSync(agencyFile(id))) throw new Error(`${agencyFile(id)} already exists`);
    await runAs(a, '', async () => {
      prepare(a);
      const agentId = repo.nextId('agents');
      repo.create('agents', {
        id: agentId,
        agent_id: String(agentId),
        user_id: String(agentId),
        type: '2',
        fullname: admin.name,
        email: admin.email,
        job_role: null,
        can_edit_company: true,
      });
      await addAccount({
        login: admin.email,
        password: admin.password,
        level: 'super',
        agentId,
        mustChange: admin.mustChange,
        by: PLATFORM,
      });
    });
  } catch (e) {
    platformDb.prepare('DELETE FROM agencies WHERE id = ?').run(id);
    closeAgency(id);
    throw e;
  }
  platformDb.prepare('UPDATE agencies SET active = 1 WHERE id = ?').run(id);
  return getAgency(id);
}

export function updateAgency(id, patch) {
  const a = getAgency(id) || fail(404, 'This agency no longer exists');
  const n = {
    ...a,
    ...patch,
    subdomain: patch.subdomain == null ? a.subdomain : checkSubdomain(patch.subdomain, a.id),
  };
  platformDb
    .prepare('UPDATE agencies SET subdomain = ?, name = ?, email = ?, phone = ?, active = ? WHERE id = ?')
    .run(n.subdomain, n.name, n.email, n.phone, n.active ? 1 : 0, a.id);
  return getAgency(id);
}

// The database is moved to deleted/, not erased, so a mistake can be undone by hand
export function deleteAgency(id) {
  const a = getAgency(id) || fail(404, 'This agency no longer exists');
  platformDb.prepare('DELETE FROM agencies WHERE id = ?').run(a.id);
  try {
    runAs(a, '', () => db.exec('PRAGMA wal_checkpoint(TRUNCATE)'));
  } finally {
    closeAgency(a.id);
  }
  const dir = path.join(DATA_DIR, 'deleted');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.renameSync(agencyFile(a.id), path.join(dir, `${a.id}-${a.subdomain}-${Date.now()}.db`));
  for (const x of ['-wal', '-shm']) fs.rmSync(agencyFile(a.id) + x, { force: true });
  return a;
}
