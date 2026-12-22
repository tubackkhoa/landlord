// Seeds SQLite from data/seed.json (captured from the live site). Runs automatically when the DB is empty.
import fs from 'node:fs';
import path from 'node:path';
import { db, repo, RESOURCES } from './db.js';

export function seed({ reset = false } = {}) {
  if (!reset && repo.count('landlords') > 0) return false;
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
    if (fs.existsSync(f)) { repo.kvSet(role, JSON.parse(fs.readFileSync(f, 'utf8'))); }
  }
  db.exec("DELETE FROM files; DELETE FROM kv WHERE key LIKE 'tenant_state%' OR key LIKE 'landlord_state%'"); // edits made in the app
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get()) db.exec('DELETE FROM sessions');
  db.exec('COMMIT');
  console.log('seeded', Object.fromEntries(RESOURCES.map(r => [r, repo.count(r)])));
  return true;
}

if (process.argv[1] === import.meta.filename) seed({ reset: process.argv.includes('--reset') });
