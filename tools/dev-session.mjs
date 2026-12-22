// Local testing only: creates a session straight in the local database and prints the cookie.
//   DB_FILE=... node tools/dev-session.mjs <agent|tenant|landlord> [email]
import { createSession, userFor } from '../server/auth.js';
const [role, email] = process.argv.slice(2);
if (!userFor(role, email)) { console.error(`no ${role} with that email`); process.exit(1); }
console.log('gl_session=' + createSession({ role, email }));
