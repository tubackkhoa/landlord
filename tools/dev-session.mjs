// Local testing only: creates a session straight in the local database and prints the cookie.
//   node tools/dev-session.mjs <agency subdomain> <agent|tenant|landlord> <email or username>
import { createSession, userFor } from '../server/auth/auth.js';
import { runAs } from '../server/core/db.js';
import { bySubdomain } from '../server/platform/agencies.js';

const [subdomain, role, email] = process.argv.slice(2),
  a = bySubdomain(subdomain);
if (!a) {
  console.error('no such agency');
  process.exit(1);
}
runAs(a, '', () => {
  if (!userFor(role, email)) {
    console.error(`no ${role} with that email`);
    process.exit(1);
  }
  console.log('gl_session=' + createSession({ role, email }));
});
