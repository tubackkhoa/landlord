// Fills an agency with the Oliver Suites data captured from the live site (data/seed*.json).
//   npm run seed        creates the agency "oliversuites" if needed (sign in: agent / agent-local), or resets its data
import fs from 'node:fs';
import path from 'node:path';
import { db, repo, runAs } from './core/db.js';
import { RESOURCES } from './core/schema.js';
import { bySubdomain, createAgency } from './platform/agencies.js';

function seed() {
  const data = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../data/seed.json'), 'utf8'));
  if (data.agents && !Array.isArray(data.agents)) data.agents = data.agents.data || [];
  data.agents = data.agents.map(a => ({ ...a, id: +(a.agent_id ?? a.id) }));
  db.exec('BEGIN');
  for (const r of RESOURCES) {
    db.exec(`DELETE FROM ${r}`);
    for (const row of data[r] || []) repo.create(r, row);
  }
  for (const [k, v] of Object.entries(data.kv || {})) repo.kvSet(k, v);
  // per-role captured data (seed-tenant.json, seed-landlord.json)
  for (const role of ['tenant', 'landlord']) {
    const f = path.resolve(import.meta.dirname, `../data/seed-${role}.json`);
    if (fs.existsSync(f)) {
      repo.kvSet(role, JSON.parse(fs.readFileSync(f, 'utf8')));
    }
  }
  db.exec("DELETE FROM files; DELETE FROM kv WHERE key LIKE 'tenant_state%' OR key LIKE 'landlord_state%'"); // edits made in the app
  // the local admin signs in as the first captured agent
  db.exec('DELETE FROM sessions');
  db.prepare("UPDATE accounts SET login = 'agent', agent_id = ? WHERE is_admin = 1").run(data.agents[0].id);
  db.exec('COMMIT');
  console.log('seeded', Object.fromEntries(RESOURCES.map(r => [r, repo.count(r)])));
}

const sub = 'oliversuites';
const a =
  bySubdomain(sub) ||
  (await createAgency({
    subdomain: sub,
    name: 'Oliver Suites Ltd',
    email: '',
    logo: '/logo.png',
    admin: { name: 'Local admin', email: 'agent', password: 'agent-local' },
  }));
runAs(a, '', seed);
