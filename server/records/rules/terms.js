// See ../index.js for what build, after and remove do
import { CERTIFICATES, FEE_FREQUENCY, FEE_TYPES, feeText, LETTING_RIGHTS } from '../../../shared/tenancy.js';
import { shortAddress } from '../../core/format.js';
import { fail } from '../../core/http.js';
import { need, oneOf, validDate } from '../../core/validate.js';
import { CERTIFICATE_BY, existing, property, SERVICE_LEVELS } from '../lookups.js';

// The optional parts of Terms of Business: set-up fee, letting rights, dates, certificates, services and clauses
function termsDetails(d) {
  if (d == null) return {};
  if (typeof d !== 'object' || Array.isArray(d)) fail(400, 'details must be an object');
  const out = {},
    words = (v, label) => {
      if (v != null && typeof v !== 'string' && typeof v !== 'number') fail(400, `${label} must be text`);
      const s = String(v ?? '').trim();
      return s.length > 2000 ? fail(400, `${label} is too long`) : s;
    };
  for (const [k, label] of [
    ['fee', 'Management fee'],
    ['setup', 'Set-up fee'],
  ])
    if (d[k]) {
      oneOf(d[k].type, Object.keys(FEE_TYPES), label);
      if (!(+d[k].amount > 0) || (d[k].type === 'percent' && +d[k].amount > 100))
        fail(400, `${label}: enter the amount`);
      out[k] = {
        type: d[k].type,
        amount: +d[k].amount,
        ...(k === 'setup' && { frequency: d.setup.frequency || 'One-off' }),
      };
      if (k === 'setup') oneOf(out.setup.frequency, FEE_FREQUENCY, 'Set-up fee frequency');
    }
  if (d.lettingRights) {
    oneOf(d.lettingRights, Object.keys(LETTING_RIGHTS), 'Sole or multi agency');
    out.lettingRights = d.lettingRights;
  }
  for (const [k, label] of [
    ['initialRent', 'Initial rent'],
    ['deposit', 'Deposit'],
  ])
    if (d[k] != null && d[k] !== '') out[k] = +d[k] >= 0 ? +d[k] : fail(400, `${label} must be a number`);
  for (const [k, label] of [
    ['vacantFrom', 'Empty from'],
    ['readyFrom', 'Ready from'],
  ])
    if (d[k]) out[k] = validDate(d[k], label).slice(0, 10);
  if (typeof d.rentProtection === 'boolean') out.rentProtection = d.rentProtection;
  for (const k of Object.keys(CERTIFICATES))
    if (d[k]) {
      oneOf(d[k], CERTIFICATE_BY, 'Who arranges the certificate');
      out[k] = d[k];
    }
  for (const [k, label] of [
    ['services', 'Service'],
    ['clauses', 'Clause'],
  ])
    if (d[k] != null) {
      if (!Array.isArray(d[k]) || d[k].length > 50) fail(400, `${label}s must be a list`);
      out[k] = d[k]
        .map(x => ({ title: words(x?.title, label), description: words(x?.description, label) }))
        .filter(x => x.description);
    }
  return out;
}

// Terms of Business between the agency and a landlord. The landlord signs them in the landlord hub (routes/landlord/terms.js).
export const termsRules = {
  build(b, prev, ctx) {
    if (prev?.status === 'signed')
      fail(409, 'These terms are signed and can no longer be changed. Add new ones instead.');
    const n = { serviceLevel: 'LET', managementFee: '', feeFrequency: 'Monthly', text: '', ...prev, ...b };
    const l = existing('landlords', n.landlordId, 'landlord'),
      p = property(n.propertyId);
    if (!p.landlordIds?.includes(l.id)) fail(400, `${l.name} is not a landlord of this property`);
    n.details = termsDetails(n.details);
    if (n.details.fee) n.managementFee = feeText(n.details.fee);
    need(n, { managementFee: 'Fee', text: 'Terms' });
    oneOf(n.serviceLevel, [...SERVICE_LEVELS, 'INTRODUCTION'], 'Service level');
    oneOf(n.feeFrequency, FEE_FREQUENCY, 'Fee frequency');
    return {
      ...n,
      landlordId: l.id,
      propertyId: p.id,
      landlord: l.name,
      address: shortAddress(p),
      status: 'sent',
      version: (prev?.version || 0) + 1,
      signedAt: null,
      signedBy: null,
      createdAt: prev?.createdAt || new Date().toISOString(),
      createdBy: prev?.createdBy || ctx.user?.name || 'Agent',
    };
  },
};
