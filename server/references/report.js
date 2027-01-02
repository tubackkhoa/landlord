// The reference report for the landlord
import { affordable } from '../../shared/tenancy.js';
import { repo } from '../core/db.js';
import { fail } from '../core/http.js';
import { notifyAgency, tenancyPage } from '../email/notify.js';
import { pdf } from '../letters/pdf.js';
import { placeOf } from '../letters/templates.js';
import { note } from '../tenancies/journal.js';
import { sharesOf } from '../tenancies/people.js';
import { people, referencesOf, SECTIONS } from './store.js';

const yes = v => (v ? 'Yes' : 'No');

// What the landlord may read: the outcome of each part, not the ID, bank papers or contact details
export function reportText(t) {
  return (
    people(t)
      .map(p => {
        const x = referencesOf(p.id),
          a = x.answers || {},
          l = x.referees?.landlord?.answers,
          e = x.referees?.employer?.answers,
          share = sharesOf(t)[p.id];
        return [
          `# ${p.contactDetails?.fullname}`,
          `Decision: ${x.passedAt ? 'accepted' : x.rejectedAt ? 'not accepted' : 'not decided yet'}`,
          ...Object.entries(SECTIONS).map(
            ([k, label]) =>
              `- ${label}: ${{ passed: 'passed', attention: 'needs attention', failed: 'failed' }[x.checks?.[k]?.result] || 'not recorded'}`,
          ),
          ...(a.yearlyIncome != null
            ? [
                `Work: ${a.employment}. Declared yearly income £${a.yearlyIncome.toLocaleString('en-GB')}, enough for £${affordable(a.yearlyIncome).toLocaleString('en-GB')} a month. Their share of the rent is £${share.toLocaleString('en-GB')}.`,
                `Declared debt judgments in the last 6 years: ${yes(a.adverseCredit).toLowerCase()}`,
              ]
            : ['The reference form has not been sent yet.']),
          ...(l
            ? [
                `Current landlord: rent paid late: ${l.late.toLowerCase()}. Would rent to them again: ${l.again.toLowerCase()}.`,
              ]
            : []),
          ...(e
            ? [`Employer: works there: ${e.employed.toLowerCase()}. ${e.contract}, ${e.basis.toLowerCase()}.`]
            : []),
          ...(p.guarantor?.name ? [`Guarantor: ${p.guarantor.name}`] : []),
        ].join('\n');
      })
      .join('\n') +
    '\n# About this report\nThe agency recorded these results from the applicants, their landlords and employers. A result is not a guarantee.'
  );
}

export const reportPdf = t => pdf(`Reference report: ${placeOf(t)}`, reportText(t), { footer: placeOf(t) });

export const reportFor = t => {
  const r = t.detail?.report;
  return r?.sentAt
    ? {
        id: t.id,
        address: placeOf(t),
        sentAt: r.sentAt,
        signOff: r.signOff,
        version: r.version,
        approvedAt: r.approvedAt || null,
        approvedBy: r.approvedBy || null,
      }
    : fail(404, 'not found');
};

export const reportWaits = t => !!t.detail?.report?.signOff && !t.detail.report.approvedAt && t.tenancy.stage <= 4;

export function approveReport(t, b, user) {
  const r = reportFor(t);
  if (r.approvedAt) fail(409, 'You have already approved this report');
  if (!r.signOff) fail(409, 'This report does not need an approval');
  if (b?.version !== r.version) fail(409, 'Your agent has sent a newer report. Reload the page to read it');
  repo.update('tenancies', t.id, {
    detail: {
      ...t.detail,
      report: { ...t.detail.report, approvedAt: new Date().toISOString(), approvedBy: user.name },
    },
  });
  note(t.id, user, 'The landlord approved the reference report');
  notifyAgency(
    'The landlord approved the tenants',
    `${user.name} approved the reference report for ${placeOf(t)}.`,
    tenancyPage(t.id),
  );
  return reportFor(repo.get('tenancies', t.id));
}
