import { CLAIM_STATUS, SCHEDULE_STATUS } from '../../../../shared/tenancy';
import { f, PROPERTY, req, today, without } from '../fields';

const CLAIMS = CLAIM_STATUS.map(x => [x, x]),
  SCHEDULE = SCHEDULE_STATUS.map(x => [x, x]);

export const policiesSpec = {
  noun: 'policy',
  name: r => r.uniqueReferenceNumber,
  fields: () => [
    f('policyStatus', 'Status', 'select', {
      ...req,
      options: [
        ['requested', 'Requested'],
        ['approved', 'Approved'],
        ['expired', 'Expired'],
        ['cancelled', 'Cancelled'],
      ],
    }),
    f('renewalStatus', 'Renewal status', 'select', {
      options: [
        ['auto_renewing', 'Auto renewing'],
        ['opted_out', 'Opted out'],
        ['', 'Not set'],
      ],
    }),
    f('coverStartDate', 'Start date', 'date', req),
    f('coverEndDate', 'End date', 'date', req),
  ],
  read: r => ({ ...r, renewalStatus: r.renewalStatus || '' }),
  write: v => ({
    policyStatus: v.policyStatus,
    renewalStatus: v.renewalStatus || null,
    coverStartDate: v.coverStartDate,
    coverEndDate: v.coverEndDate,
  }),
};

export const claimsSpec = {
  noun: 'claim',
  name: r => `claim for ${r.address}`,
  addNote: 'Recorded here only. The insurer is not contacted.',
  fields: () => [
    f('policyId', 'Policy', 'select', { ...req, from: 'policies' }),
    f('date', 'Claim date', 'date', req),
    f('amount', 'Rent owed (£)', 'number'),
    f('status', 'Status', 'select', { ...req, options: CLAIMS }),
    f('rentSchedule', 'Rent schedule', 'select', { ...req, options: SCHEDULE }),
    f('paid', 'Total payments made to date (£)', 'number'),
    f('paidDate', 'Most recent payment', 'date'),
    f('notes', 'Notes', 'textarea'),
  ],
  initial: { date: today(), status: 'Review pending', rentSchedule: 'Missing' },
  read: r => ({ ...r, paid: r.paid || '', paidDate: r.paidDate || '' }),
  write: v => without(v, 'id', 'address', 'policyReference', 'propertyId'),
};

export const landlordRequestsSpec = {
  noun: 'landlord request',
  name: r => `request from ${r.landlord}`,
  fields: () => [
    f('landlordId', 'Landlord', 'select', { ...req, from: 'landlords' }),
    PROPERTY,
    f('requested', 'Requested', 'date', req),
    f('tenancyStart', 'Tenancy start', 'date'),
    f('charge', 'You charge (£)', 'number'),
    f('status', 'Status', 'select', { ...req, options: ['Pending', 'Approved', 'Declined'].map(x => [x, x]) }),
  ],
  initial: { requested: today(), status: 'Pending' },
  read: r => r,
  write: v => without(v, 'id', 'landlord', 'address'),
};

export const rentPaymentsSpec = {
  noun: 'payment',
  name: r => `the payment of £${r.amount}`,
  fields: () => [
    f('amount', 'Amount received (£)', 'number', req),
    f('date', 'Date received', 'date', req),
    f('note', 'Note'),
  ],
  initial: { date: today() },
  read: r => r,
  write: v => ({ tenancyId: v.tenancyId, month: v.month, amount: v.amount, date: v.date, note: v.note || '' }),
};

export const productsSpec = {
  noun: 'product',
  name: r => r.productCode,
  path: () => '/rent-protection/products',
  fields: () => [
    f('productCode', 'Product', 'text', req),
    f('provider', 'Provider', 'text', req),
    f('months', 'Term (months)', 'number', req),
    f('rentFrom', 'Lowest monthly rent (£)', 'number'),
    f('rentTo', 'Highest monthly rent (£)', 'number', req),
    f('fee', 'Provider fee (£)', 'number', req),
    f('paymentPlan', 'Payment', 'select', {
      ...req,
      options: [
        ['One-off', 'One-off'],
        ['Monthly', 'Monthly'],
      ],
    }),
    f('price', 'Landlord price (£, empty = not set)', 'number'),
  ],
  initial: { months: 12, rentFrom: 0, paymentPlan: 'One-off' },
  read: r => ({
    productCode: r.productCode,
    provider: r.provider,
    months: r.months,
    rentFrom: r.rentRange.from.amount / 100,
    rentTo: r.rentRange.to.amount / 100,
    fee: r.goodlordFee.amount / 100,
    paymentPlan: r.paymentPlan,
    price: r.price ? r.price.amount / 100 : '',
  }),
  write: v => v,
};
