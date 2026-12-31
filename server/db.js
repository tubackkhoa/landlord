// Generic JSON-document store on SQLite (node:sqlite, no native deps).
// Every resource is a table (id INTEGER PK, data JSON, updated_at).
// Each agency has its own database file. `db` and `repo` always use the agency of the current request (runAs);
// outside of one they throw, so code can never read another agency's data by accident.
import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const RESOURCES = ['landlords', 'tenancies', 'properties', 'applications', 'moves', 'referencing', 'agents', 'certificates', 'policies', 'claims', 'landlord_requests', 'terms', 'rent_payments'];
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(import.meta.dirname, '../data/platform'));

const SCHEMA = `
${RESOURCES.map(r => `CREATE TABLE IF NOT EXISTS ${r} (id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);`).join('\n')}
CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, property_id INTEGER, name TEXT NOT NULL, mime TEXT NOT NULL, content BLOB NOT NULL); -- uploaded property documents
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, role TEXT NOT NULL, email TEXT, provider TEXT, expires_at INTEGER NOT NULL);
-- tenants' and landlords' own passwords, and the emailed links to choose one (logins.js)
CREATE TABLE IF NOT EXISTS logins (email TEXT PRIMARY KEY, password TEXT NOT NULL, changed_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS password_links (token TEXT PRIMARY KEY, role TEXT NOT NULL, email TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS access_requests (id INTEGER PRIMARY KEY, role TEXT NOT NULL, email TEXT NOT NULL, name TEXT, provider TEXT,
  status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, last_at TEXT NOT NULL, UNIQUE (role, email));
CREATE TABLE IF NOT EXISTS gmail (id INTEGER PRIMARY KEY CHECK (id = 1), email TEXT NOT NULL, token TEXT NOT NULL, connected_at TEXT NOT NULL, connected_by TEXT, broken INTEGER NOT NULL DEFAULT 0);
-- who can sign in as an agent (accounts.js); agent_id is their row in agents
CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, login TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  agent_id INTEGER NOT NULL UNIQUE, created_at TEXT NOT NULL, last_login_at TEXT);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, platform INTEGER NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL, admin INTEGER NOT NULL); -- audit.js
-- keys of outside services, encrypted (connections.js), and the online payments started with them (payments.js; amount in pence)
CREATE TABLE IF NOT EXISTS connections (provider TEXT NOT NULL, mode TEXT NOT NULL, key TEXT NOT NULL, ending TEXT NOT NULL, added_at TEXT NOT NULL, added_by TEXT, PRIMARY KEY (provider, mode));
CREATE TABLE IF NOT EXISTS checkouts (session TEXT PRIMARY KEY, tenancy_id INTEGER NOT NULL, mode TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL, problem TEXT, started_by TEXT, origin TEXT, created_at TEXT NOT NULL, paid_at TEXT);
CREATE TABLE IF NOT EXISTS branding (id INTEGER PRIMARY KEY CHECK (id = 1), theme TEXT, logo BLOB, mime TEXT, version INTEGER NOT NULL DEFAULT 0); -- branding.js`;
// Columns added after an agency's database may already exist
function migrate(d) {
  if (!d.prepare('PRAGMA table_info(accounts)').all().some(c => c.name === 'must_change')) d.exec('ALTER TABLE accounts ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0'); // has to choose a new password first
  if (!d.prepare('PRAGMA table_info(accounts)').all().some(c => c.name === 'is_super')) d.exec('ALTER TABLE accounts ADD COLUMN is_super INTEGER NOT NULL DEFAULT 0; UPDATE accounts SET is_super = is_admin'); // until then every admin had these rights
  if (!d.prepare('PRAGMA table_info(branding)').all().some(c => c.name === 'details')) d.exec('ALTER TABLE branding ADD COLUMN details TEXT');
  if (!d.prepare('PRAGMA table_info(files)').all().some(c => c.name === 'tenancy_id')) d.exec('ALTER TABLE files ADD COLUMN tenancy_id INTEGER'); // contracts and other tenancy documents
  // claims kept shorter lists of statuses before
  for (const [k, names] of [['status', { 'Under review': 'Review pending', 'Rent schedule needed': 'Incomplete claim submission', 'In progress': 'Claim accepted' }], ['rentSchedule', { 'Not provided': 'Missing', Provided: 'Submitted' }]])
    for (const [old, now] of Object.entries(names)) d.prepare(`UPDATE claims SET data = json_set(data, '$.${k}', ?) WHERE json_extract(data, '$.${k}') = ?`).run(now, old);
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

// What the search box looks through. Every word has to be found somewhere in the record.
const address = a => [a?.address1 ?? a?.line1, a?.address2 ?? a?.line2, a?.city ?? a?.line3, a?.postcode];
const SEARCH = {
  landlords: x => [x.name, x.companyName, x.email, x.phone, ...address(x.address)],
  properties: x => address(x.address),
  tenancies: x => [...address(x.property?.address), ...(x.detail?.tenants || []).flatMap(t => [t.contactDetails?.fullname, t.email, t.contactDetails?.phone])],
  applications: x => [x.applicantName, x.applicantEmail, x.applicantPhoneNumber, ...address(x.propertyAddress)],
  moves: x => [...address(x.propertyAddress), x.type?.replace('-', ' ')],
  referencing: x => [...address(x.address), ...(x.applicants || []).flatMap(a => [a.fullName, a.email, a.phone])],
  agents: x => [x.fullname, x.email, x.job_role],
  certificates: x => [...address(x.address), x.certificateType?.replace(/-/g, ' ')],
  policies: x => [...address(x.propertyAddress || x.address), x.uniqueReferenceNumber, x.provider, x.productDescription],
  claims: x => [x.address, x.policyReference, x.status, x.notes],
  landlord_requests: x => [x.landlord, x.address, x.status],
  terms: x => [x.landlord, x.address, x.status],
  rent_payments: x => [x.address, x.note],
};
const matches = (r, q) => { const words = String(q).toLowerCase().split(/[\s,]+/).filter(Boolean); return x => { const text = SEARCH[r](x).filter(Boolean).join(' ').toLowerCase(); return words.every(w => text.includes(w)); }; };

export const repo = {
  list(r, { q = '', limit = 25, offset = 0, where = {}, sort, filter } = {}) {
    check(r);
    const int = (v, d) => (Number.isInteger(+v) && +v >= 0 ? +v : d); limit = int(limit, 25); offset = int(offset, 0); sort = sort && String(sort);
    const conds = []; const args = [];
    if (q || filter) { const found = q ? matches(r, q) : () => true; conds.push(`id IN (${repo.all(r).filter(x => found(x) && (!filter || filter(x))).map(x => x.id).join(',')})`); }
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
  kvRemove: k => db.prepare('DELETE FROM kv WHERE key = ?').run(k),
  kvSet: (k, v) => db.prepare('INSERT OR REPLACE INTO kv (key, data) VALUES (?, ?)').run(k, JSON.stringify(v)),
};
