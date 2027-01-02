// Tenant portal API. Everything is scoped to the signed-in tenant: ?t=<tenant id> selects one of their own
// tenancies (one tenant id per tenancy; default = newest), any other id is a 404.
// Data = the agent's tenancy records, or the captured portal responses (kv 'tenant') for a captured tenant without one.
// Edits live in kv 'tenant_state:<tenant id>'; the phone number is also written to the tenancy record.
import { Router } from 'express';
import { applicationRoutes } from './application.js';
import { moveInRoutes } from './move-in.js';
import { fileRoutes, overviewRoutes, referenceFormRoutes } from './overview.js';
import { deletionRoutes, guarantorRoutes, profileRoutes } from './profile.js';
import { signingRoutes } from './signing.js';

const r = Router();
overviewRoutes(r); // first: it decides which of their tenancies a request is about
profileRoutes(r);
fileRoutes(r);
referenceFormRoutes(r);
signingRoutes(r);
applicationRoutes(r);
moveInRoutes(r);
guarantorRoutes(r);
deletionRoutes(r);

export default r;
