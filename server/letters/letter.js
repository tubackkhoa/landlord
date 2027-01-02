// One letter of a tenancy: whether it is ready, its PDF and its signatures
import crypto from 'node:crypto';
import { repo } from '../core/db.js';
import { agentSigns, agreementOf, hasSignature } from '../tenancies/lifecycle.js';
import { pdf } from './pdf.js';
import { fieldsOf, fill, KINDS, placeOf, templateOf } from './templates.js';

// Did something change after the agreement was written from the template?
export const factsOf = t => {
  const { today, ...f } = fieldsOf(t);
  return crypto
    .createHash('sha256')
    .update(fill(templateOf('agreement').text, f))
    .digest('hex');
};

export const letterState = t => {
  const a = agreementOf(t);
  return {
    ready: templateOf('agreement').approved,
    written: !!a?.written,
    changed: !!a?.written && !hasSignature(t) && a.facts !== factsOf(t),
  };
};
const titleOf = (kind, t) => `${KINDS[kind]}: ${placeOf(t)}`;

export const letterPdf = (kind, t, opt) =>
  pdf(titleOf(kind, t), fill(templateOf(kind).text, fieldsOf(t)), { footer: placeOf(t), ...opt });

const when = d =>
  d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/London' }) : '';

// Who signed the agreement and when, to keep with it
export const signatureText = t => {
  const owners = repo.getMany('landlords', repo.get('properties', t.property.id)?.landlordIds),
    a = agreementOf(t);
  return [
    'This page records the electronic signatures on the agreement below.',
    `Agreement: ${a?.fileName || '-'} (file ${a?.fileId ?? '-'}, added ${when(a?.addedAt)})`,
    `Property: ${placeOf(t)}`,
    '# Landlord',
    ...(agentSigns(t)
      ? [
          t.detail.agentSignature
            ? `- ${t.detail.agentSignature.name}, for the landlord: signed ${when(t.detail.agentSignature.at)}`
            : '- The agent, for the landlord: not signed yet',
        ]
      : t.tenancy.landlords || []
    ).map((l, i) =>
      typeof l === 'string'
        ? l
        : `- ${l.signedName || owners[i]?.name || 'Landlord'}: ${l.signedAt ? `signed ${when(l.signedAt)}` : l.signed ? 'signed' : 'not signed yet'}`,
    ),
    '# Tenants',
    ...(t.detail?.tenants || []).map(
      x =>
        `- ${x.signedName || x.contactDetails?.fullname}: ${x.signedAt ? `signed ${when(x.signedAt)}` : x.allSigned ? 'signed' : 'not signed yet'}`,
    ),
  ].join('\n');
};
