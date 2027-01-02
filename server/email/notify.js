// Tells the agency by email that something waits for it: a tenant or landlord did their part, or someone asked for access.
// Goes to the tenancy contact email (Manage branch > Company details), or else the agency's own. Without Gmail nothing is sent;
// the home page shows the same work.
import { repo } from '../core/db.js';
import { gmailStatus, sendGmail } from './gmail.js';
import { agencyMessage } from './messages.js';

const HOME = '/company/main/agent_home';

export const tenancyPage = id => `/company/main/tenancy/${id}/overview`;

export function notifyAgency(subject, line, page = HOME) {
  setImmediate(async () => {
    // after the change itself is saved
    try {
      const c = repo.kvGet('company') || {},
        to = c.tenancyContactEmail || c.email;
      if (!to || !gmailStatus().ready) return;
      const r = await sendGmail(agencyMessage(to, subject, line, page));
      if (r.status === 'failed') console.error('email to the agency failed:', r.error);
    } catch (e) {
      console.error('email to the agency failed:', e.message);
    }
  });
}
