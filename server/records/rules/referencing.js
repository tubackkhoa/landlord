// See ../index.js for what build, after and remove do
import { fail } from '../../core/http.js';
import { oneOf, validDate } from '../../core/validate.js';
import { property } from '../lookups.js';

export const referencingRules = {
  build(b, prev) {
    const n = { outcome: null, tenancyType: 'AST', repositStatus: null, tab: 'open', ...prev, ...b };
    if (b.propertyId) n.address = { ...property(b.propertyId).address };
    if (
      !Array.isArray(n.applicants) ||
      !n.applicants.length ||
      n.applicants.some(a => typeof a?.fullName !== 'string' || !a.fullName.trim())
    )
      fail(400, 'At least one applicant with a full name is required');
    n.applicants = n.applicants.map((a, i) => ({
      id: `${Date.now()}${i}`,
      email: '',
      phone: '',
      outcome: 'Pending Submission',
      sections: null,
      ...a,
    }));
    n.outcome = n.outcome || null;
    oneOf(n.outcome, [null, 'accepted', 'declined'], 'Decision');
    n.tab = n.outcome ? 'accepted' : 'open';
    oneOf(n.tenancyType, ['AST', 'ASSURED'], 'Tenancy type');
    if (!n.address?.address1) fail(400, 'Address is required');
    validDate(n.moveInDate, 'Move in date');
    return n;
  },
};
