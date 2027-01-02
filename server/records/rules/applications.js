// See ../index.js for what build, after and remove do
import { lineAddr } from '../../core/format.js';
import { fail } from '../../core/http.js';
import { newToken } from '../../core/passwords.js';
import { isEmail, need, oneOf, validDate } from '../../core/validate.js';
import { property } from '../lookups.js';

export const applicationsRules = {
  build(b, prev, ctx) {
    const n = {
      agentEmail: ctx.user?.email || null,
      applicantAddress: {},
      applicantPhoneNumber: '',
      dateFormSent: new Date().toISOString(),
      applicationIsComplete: false,
      status: 'active',
      analysis: { score: null, status: 'unscored' },
      ...prev,
      ...b,
    };
    need(n, { applicantName: 'Applicant name', applicantEmail: 'Applicant email' });
    if (!isEmail(n.applicantEmail)) fail(400, 'Applicant email is not valid');
    oneOf(n.status, ['active', 'archived'], 'Status');
    validDate(n.dateFormSent, 'Date sent');
    const p = property(n.propertyId);
    return { ...n, token: prev?.token || newToken(), propertyId: p.id, propertyAddress: lineAddr(p.address) }; // the token opens the public form (tenancies/apply.js)
  },
};
