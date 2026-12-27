// Generic JSON-document store on SQLite (node:sqlite, no native deps).
// Every resource is a table (id INTEGER PK, data JSON, updated_at).
// Each agency has its own database file. `db` and `repo` always use the agency of the current request (runAs);
// outside of one they throw, so code can never read another agency's data by accident.
import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const RESOURCES = ['landlords', 'tenancies', 'properties', 'applications', 'moves', 'referencing', 'agents', 'certificates', 'policies', 'claims', 'landlord_requests'];
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(import.meta.dirname, '../data/platform'));

const SCHEMA = `
${RESOURCES.map(r => `CREATE TABLE IF NOT EXISTS ${r} (id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);`).join('\n')}
CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, property_id INTEGER, name TEXT NOT NULL, mime TEXT NOT NULL, content BLOB NOT NULL); -- uploaded property documents
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, role TEXT NOT NULL, email TEXT, provider TEXT, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS access_requests (id INTEGER PRIMARY KEY, role TEXT NOT NULL, email TEXT NOT NULL, name TEXT, provider TEXT,
  status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, last_at TEXT NOT NULL, UNIQUE (role, email));
CREATE TABLE IF NOT EXISTS gmail (id INTEGER PRIMARY KEY CHECK (id = 1), email TEXT NOT NULL, token TEXT NOT NULL, connected_at TEXT NOT NULL, connected_by TEXT, broken INTEGER NOT NULL DEFAULT 0);
-- who can sign in as an agent (accounts.js); agent_id is their row in agents
CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, login TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  agent_id INTEGER NOT NULL UNIQUE, created_at TEXT NOT NULL, last_login_at TEXT);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, platform INTEGER NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL, admin INTEGER NOT NULL); -- audit.js
CREATE TABLE IF NOT EXISTS branding (id INTEGER PRIMARY KEY CHECK (id = 1), theme TEXT, logo BLOB, mime TEXT, version INTEGER NOT NULL DEFAULT 0); -- branding.js`;
// Columns added after an agency's database may already exist
function migrate(d) {
  if (!d.prepare('PRAGMA table_info(accounts)').all().some(c => c.name === 'must_change')) d.exec('ALTER TABLE accounts ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0'); // has to choose a new password first
  if (!d.prepare('PRAGMA table_info(accounts)').all().some(c => c.name === 'is_super')) d.exec('ALTER TABLE accounts ADD COLUMN is_super INTEGER NOT NULL DEFAULT 0; UPDATE accounts SET is_super = is_admin'); // until then every admin had these rights
  if (!d.prepare('PRAGMA table_info(branding)').all().some(c => c.name === 'details')) d.exec('ALTER TABLE branding ADD COLUMN details TEXT');
  return d;
}

export function openDatabase(file, schema = SCHEMA) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const d = new DatabaseSync(file);
  d.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;'); d.exec(schema);
  return d;
}

// ---------- which agency ----------
const context = new AsyncLocalStorage(); // { agency, db, origin }
const open = new Map(); // agency id -> database
export const agencyFile = id => path.join(DATA_DIR, 'agencies', `${+id}.db`);
export function runAs(agency, origin, fn) {
  if (!open.has(agency.id)) open.set(agency.id, migrate(openDatabase(agencyFile(agency.id))));
  return context.run({ agency, origin, db: open.get(agency.id) }, fn);
}
export function closeAgency(id) { open.get(id)?.close(); open.delete(id); }
const current = () => context.getStore() || (() => { throw new Error('No agency selected for this database call'); })();
export const agency = () => current().agency;
export const origin = () => current().origin; // e.g. https://oliversuites.smartprop.ai
export const db = new Proxy({}, { get(_, k) { const d = current().db, v = d[k]; return typeof v === 'function' ? v.bind(d) : v; } });

const check = r => { if (!RESOURCES.includes(r)) throw Object.assign(new Error('unknown resource ' + r), { status: 404 }); return r; };
const parse = row => row && { ...JSON.parse(row.data), id: row.id };

export const repo = {
  list(r, { q = '', limit = 25, offset = 0, where = {}, sort } = {}) {
    check(r);
    const int = (v, d) => (Number.isInteger(+v) && +v >= 0 ? +v : d); limit = int(limit, 25); offset = int(offset, 0); sort = sort && String(sort);
    const conds = []; const args = [];
    if (q) { conds.push('data LIKE ?'); args.push(`%${q}%`); }
    for (const [k, v] of Object.entries(where)) {
      if (!/^[\w-]+(\.[\w-]+)*$/.test(k)) throw Object.assign(new Error('invalid filter ' + k), { status: 400 });
      // some captured ids are strings, others numbers: match both
      conds.push(`json_extract(data, ?) IN (?, ?)`); args.push('$.' + k, String(v), /^-?\d+(\.\d+)?$/.test(v) ? +v : v === 'true' ? 1 : v === 'false' ? 0 : String(v));
    }
    const w = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    const total = db.prepare(`SELECT count(*) c FROM ${r} ${w}`).get(...args).c;
    // sort: 'field.path' asc, '-field.path' desc
    const order = sort ? `json_extract(data, '$.${sort.replace(/^-/, '').replace(/[^\w.]/g, '')}') ${sort.startsWith('-') ? 'DESC' : 'ASC'}` : 'rowid';
    const rows = db.prepare(`SELECT * FROM ${r} ${w} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, +limit, +offset);
    return { total, limit: +limit, offset: +offset, results: rows.map(parse) };
  },
  all: r => db.prepare(`SELECT * FROM ${check(r)} ORDER BY rowid`).all().map(parse),
  get: (r, id) => parse(db.prepare(`SELECT * FROM ${check(r)} WHERE id = ?`).get(+id)),
  getMany: (r, ids = []) => ids.map(id => repo.get(r, id)).filter(Boolean),
  create(r, data) {
    check(r);
    const id = data.id ?? (db.prepare(`SELECT coalesce(max(id),0)+1 n FROM ${r}`).get().n);
    db.prepare(`INSERT OR REPLACE INTO ${r} (id, data) VALUES (?, ?)`).run(+id, JSON.stringify({ ...data, id: +id }));
    return repo.get(r, id);
  },
  // ids are never reused, even after deleting the newest record
  nextId(name, floor = db.prepare(`SELECT coalesce(max(id), 0) n FROM ${RESOURCES.includes(name) ? name : 'files'}`).get().n) {
    const seq = repo.kvGet('id_seq') || {}; const id = Math.max(seq[name] || 0, floor) + 1;
    repo.kvSet('id_seq', { ...seq, [name]: id }); return id;
  },
  update(r, id, patch) {
    const cur = repo.get(r, id); if (!cur) return null;
    db.prepare(`UPDATE ${r} SET data = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(JSON.stringify({ ...cur, ...patch, id: +id }), +id);
    return repo.get(r, id);
  },
  remove: (r, id) => db.prepare(`DELETE FROM ${check(r)} WHERE id = ?`).run(+id).changes > 0,
  count: r => db.prepare(`SELECT count(*) c FROM ${check(r)}`).get().c,
  kvGet: k => { const row = db.prepare('SELECT data FROM kv WHERE key = ?').get(k); return row ? JSON.parse(row.data) : null; },
  kvSet: (k, v) => db.prepare('INSERT OR REPLACE INTO kv (key, data) VALUES (?, ?)').run(k, JSON.stringify(v)),
};
