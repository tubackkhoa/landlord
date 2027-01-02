// The tables of an agency's database, and the changes that older databases still need
export const RESOURCES = [
  'landlords',
  'tenancies',
  'properties',
  'applications',
  'moves',
  'referencing',
  'agents',
  'certificates',
  'policies',
  'claims',
  'landlord_requests',
  'terms',
  'rent_payments',
];

export const SCHEMA = `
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
export function migrate(d) {
  if (
    !d
      .prepare('PRAGMA table_info(accounts)')
      .all()
      .some(c => c.name === 'must_change')
  )
    d.exec('ALTER TABLE accounts ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0'); // has to choose a new password first
  if (
    !d
      .prepare('PRAGMA table_info(accounts)')
      .all()
      .some(c => c.name === 'is_super')
  )
    d.exec(
      'ALTER TABLE accounts ADD COLUMN is_super INTEGER NOT NULL DEFAULT 0; UPDATE accounts SET is_super = is_admin',
    ); // until then every admin had these rights
  if (
    !d
      .prepare('PRAGMA table_info(branding)')
      .all()
      .some(c => c.name === 'details')
  )
    d.exec('ALTER TABLE branding ADD COLUMN details TEXT');
  if (
    !d
      .prepare('PRAGMA table_info(files)')
      .all()
      .some(c => c.name === 'tenancy_id')
  )
    d.exec('ALTER TABLE files ADD COLUMN tenancy_id INTEGER'); // contracts and other tenancy documents
  // claims kept shorter lists of statuses before
  for (const [k, names] of [
    [
      'status',
      {
        'Under review': 'Review pending',
        'Rent schedule needed': 'Incomplete claim submission',
        'In progress': 'Claim accepted',
      },
    ],
    ['rentSchedule', { 'Not provided': 'Missing', Provided: 'Submitted' }],
  ])
    for (const [old, now] of Object.entries(names))
      d.prepare(`UPDATE claims SET data = json_set(data, '$.${k}', ?) WHERE json_extract(data, '$.${k}') = ?`).run(
        now,
        old,
      );
  return d;
}
