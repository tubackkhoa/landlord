// Generic JSON-document store on SQLite (node:sqlite, no native deps).
// Every resource is a table (id INTEGER PK, data JSON, updated_at).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const RESOURCES = ['landlords', 'tenancies', 'properties', 'applications', 'moves', 'referencing', 'agents', 'certificates', 'policies', 'claims', 'landlord_requests'];

const file = path.resolve(process.env.DB_FILE || path.join(import.meta.dirname, '../data/app.db'));
fs.mkdirSync(path.dirname(file), { recursive: true });
export const db = new DatabaseSync(file);
db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
for (const r of RESOURCES) db.exec(`CREATE TABLE IF NOT EXISTS ${r} (id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
db.exec('CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, property_id INTEGER, name TEXT NOT NULL, mime TEXT NOT NULL, content BLOB NOT NULL)'); // uploaded property documents
db.exec(`CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, data TEXT NOT NULL)`);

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
