// See ../index.js for what build, after and remove do
import { CLAIM_STATUS, SCHEDULE_STATUS } from '../../../shared/tenancy.js';
import { repo } from '../../core/db.js';
import { lineAddr, shortAddress, today } from '../../core/format.js';
import { fail } from '../../core/http.js';
import { need, oneOf, validDate } from '../../core/validate.js';
import { existing, property, save, where } from '../lookups.js';

export const policiesRules = {
  build(b, prev) {
    const n = {
      tenancyId: null,
      provider: '',
      policyStatus: 'requested',
      renewalStatus: 'auto_renewing',
      productDescription: '',
      claimable: false,
      claimLink: null,
      cancellable: false,
      bedroom: null,
      renewal: null,
      ...prev,
      ...b,
    };
    need(n, { coverStartDate: 'Start date', coverEndDate: 'End date' });
    validDate(n.coverStartDate, 'Start date');
    validDate(n.coverEndDate, 'End date');
    if (n.coverEndDate <= n.coverStartDate) fail(400, 'End date must be after the start date');
    oneOf(n.policyStatus, ['requested', 'approved', 'expired', 'cancelled'], 'Status');
    if (
      prev &&
      (b.propertyId == null || b.propertyId === prev.propertyId) &&
      !repo.get('properties', prev.propertyId || 0)
    )
      return n; // some captured policies have no property here
    const p = property(n.propertyId);
    const a = lineAddr(p.address);
    return { ...n, propertyId: p.id, address: a, propertyAddress: a, propertyArchived: !!p.archived };
  },
  after(n, prev) {
    if (!prev) save('policies', n.id, { policyId: n.id, uniqueReferenceNumber: `RPI${n.id}` });
  },
  remove(x) {
    const c = where('claims', c => c.policyId === x.id).length;
    if (c) fail(409, `This policy has ${c} claim${c === 1 ? '' : 's'}. Delete ${c === 1 ? 'it' : 'them'} first.`);
  },
};

export const claimsRules = {
  build(b, prev) {
    const n = {
      date: today(),
      status: 'Review pending',
      rentSchedule: 'Missing',
      amount: null,
      notes: '',
      ...prev,
      ...b,
    };
    const pol = existing('policies', n.policyId, 'policy');
    validDate(n.date, 'Claim date');
    if (n.status !== prev?.status) oneOf(n.status, CLAIM_STATUS, 'Status');
    if (n.rentSchedule !== prev?.rentSchedule) oneOf(n.rentSchedule, SCHEDULE_STATUS, 'Rent schedule');
    if (n.paidDate) validDate(n.paidDate, 'Most recent payment');
    if (n.paid != null && n.paid !== '' && !(+n.paid >= 0)) fail(400, 'Payments must be a number');
    n.paid = +n.paid || 0;
    n.paidDate ||= null;
    if (n.amount != null && n.amount !== '' && !(+n.amount >= 0)) fail(400, 'Amount must be a number');
    const a = pol.propertyAddress || pol.address || {};
    return {
      ...n,
      policyId: pol.id,
      propertyId: pol.propertyId || null,
      policyReference: pol.uniqueReferenceNumber,
      amount: n.amount === '' || n.amount == null ? null : +n.amount,
      address: [a.line1, a.line2, a.line3, a.postcode].filter(Boolean).join(', '),
    };
  },
};

export const landlordRequestsRules = {
  build(b, prev) {
    const n = { requested: today(), tenancyStart: null, charge: '', status: 'Pending', ...prev, ...b };
    const l = existing('landlords', n.landlordId, 'landlord');
    const p = property(n.propertyId);
    validDate(n.requested, 'Requested date');
    n.tenancyStart = validDate(n.tenancyStart, 'Tenancy start');
    oneOf(n.status, ['Pending', 'Approved', 'Declined'], 'Status');
    return { ...n, landlordId: l.id, propertyId: p.id, landlord: l.name, address: shortAddress(p) };
  },
};
