// Turns a database from before the platform (one agency, data/app.db) into an agency. The old file is only read.
//   node --env-file=/etc/landlord.env tools/import-agency.mjs data/app.db oliversuites "Oliver Suites Ltd" /logo.png
// The old shared sign-in (AGENT_USERNAME / AGENT_PASSWORD) becomes the agency's super admin.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { addAccount } from '../server/auth/accounts.js';
import { PLATFORM } from '../server/core/audit.js';
import { agencyFile, closeAgency, db, repo, runAs } from '../server/core/db.js';
import { createAgency, deleteAgency } from '../server/platform/agencies.js';

const [file, subdomain, name, logo] = process.argv.slice(2);
const { AGENT_USERNAME: login, AGENT_PASSWORD: password } = process.env;
if (!file || !subdomain || !name || !login || !password || !fs.existsSync(file)) {
  console.error('usage: see the top of this file; AGENT_USERNAME and AGENT_PASSWORD must be set');
  process.exit(1);
}
const a = await createAgency({
  subdomain,
  name,
  email: '',
  logo: logo || null,
  admin: { name, email: login, password },
});
try {
  closeAgency(a.id);
  for (const x of ['', '-wal', '-shm']) fs.rmSync(agencyFile(a.id) + x, { force: true });
  const old = new DatabaseSync(file, { readOnly: true });
  old.prepare('VACUUM INTO ?').run(agencyFile(a.id));
  old.close();
  await runAs(a, '', async () => {
    const user = repo.kvGet('session')?.user,
      agent = repo.all('agents').find(x => String(x.user_id) === String(user?.id)) || repo.all('agents')[0];
    await addAccount({ login, password, level: 'super', agentId: agent.id, by: PLATFORM });
    db.exec('DELETE FROM sessions'); // old sessions don't name an account
    console.log(
      `${subdomain}: agency ${a.id}, admin "${login}" (${agent.fullname}),`,
      ['landlords', 'properties', 'tenancies', 'agents'].map(r => `${repo.count(r)} ${r}`).join(', '),
    );
  });
} catch (e) {
  deleteAgency(a.id);
  throw e;
}
