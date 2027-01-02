// Letters written from a template: the tenancy agreement, the landlord's offer notice and the reference report, as PDF.
// A template is plain text (kv letter_templates): "# " starts a heading, "- " a list item, {{field}} is filled in from the tenancy.
// A line is left out when all the fields on it are empty.
import { FREQUENCY } from '../../shared/tenancy.js';
import { repo } from '../core/db.js';
import { pounds } from '../core/format.js';
import { AGREEMENT, OFFER } from './defaults.js';

export const KINDS = { agreement: 'Tenancy agreement', offer: 'Offer notice' },
  DEFAULTS = { agreement: AGREEMENT, offer: OFFER };
export const saved = () => repo.kvGet('letter_templates') || {};

export const templateOf = kind => ({
  kind,
  name: KINDS[kind],
  text: DEFAULTS[kind],
  ...saved()[kind],
  approved: !!saved()[kind],
});
const day = d =>
  d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
const join = (...a) =>
  a
    .flat()
    .map(x => (x == null ? '' : String(x).trim()))
    .filter(Boolean)
    .join(', ');

export const placeOf = t => join(['address1', 'address2', 'city', 'postcode'].map(k => t.property.address[k]));

export const rentOf = t => {
  const m = t.detail?.main || {},
    own = m.rentDetails?.amount?.amount;
  return {
    frequency: FREQUENCY[m.rentDetails?.paymentFrequency] ? m.rentDetails.paymentFrequency : 'every-calendar-month',
    amount: (own ?? m.monthlyRentalAmount?.amount ?? 0) / 100,
    monthly: (m.monthlyRentalAmount?.amount ?? 0) / 100,
  };
};

export function fieldsOf(t) {
  const c = repo.kvGet('company') || {},
    d = t.detail || {},
    m = d.main || {},
    dep = d.deposit || {},
    p = repo.get('properties', t.property.id),
    landlords = repo.getMany('landlords', p?.landlordIds),
    rent = rentOf(t),
    terms = m.terms || {};
  const s48 = landlords[0]?.detail?.section48Address,
    home = landlords[0]?.address,
    notices = s48?.address1 ? s48 : home,
    letOnly = p?.serviceLevel === 'LET',
    bank = letOnly ? landlords[0]?.detail?.bankAccount : c.bankAccount;
  const list = a => (a || []).map(x => `- ${[x.title, x.description].filter(Boolean).join(': ')}`).join('\n');
  return {
    agency: c.name,
    agency_address: join(['line1', 'line2', 'line3', 'postcode'].map(k => c.address?.[k])),
    agency_phone: c.phone,
    agency_email: c.tenancyContactEmail || c.email,
    landlords: join(landlords.map(l => l.companyName || l.name)),
    landlord_address: join(['address1', 'address2', 'city', 'postcode'].map(k => notices?.[k])),
    tenants: join((d.tenants || []).map(x => x.contactDetails?.fullname)),
    occupiers: join(m.occupiers || []),
    property: placeOf(t),
    start_date: day(t.tenancy.startDate),
    end_date: day(t.tenancy.endDate),
    rent: pounds(rent.amount),
    rent_frequency: FREQUENCY[rent.frequency].toLowerCase(),
    rent_day: m.rentDetails?.dayOfMonth || '',
    first_payment: terms.firstPayment > 0 ? pounds(terms.firstPayment) : '',
    first_payment_date: day(terms.firstPaymentDate),
    deposit: dep.amount > 0 ? pounds(dep.amount) : '',
    deposit_scheme: dep.amount > 0 ? dep.provider || '' : '',
    deposit_holder: dep.amount > 0 ? (dep.holder || 'Agent').toLowerCase() : '',
    holding_deposit: m.holdingDepositTotalAmount?.amount > 0 ? pounds(m.holdingDepositTotalAmount.amount / 100) : '',
    bills: terms.billsManaged
      ? terms.billsNote || 'The landlord or agent pays the bills'
      : 'The tenant pays the bills for the property, including council tax',
    payment_reference: m.standingOrderReference || '',
    bank_details: bank?.accountNumber
      ? `${bank.accountName || ''}, account ${bank.accountNumber}, sort code ${bank.accountSortCode || ''}`
      : '',
    clauses: list(m.additionalClauses),
    special_conditions: list(m.specialConditions),
    signed_by: terms.countersigner === 'agent' ? `${c.name || 'The agent'}, for the landlord` : 'The landlord',
    today: day(new Date()),
  };
}

export function fill(text, f) {
  return text
    .split('\n')
    .flatMap(line => {
      const keys = [...line.matchAll(/\{\{(\w+)\}\}/g)].map(x => x[1]);
      if (keys.length && keys.every(k => !f[k])) return [];
      return [line.replace(/\{\{(\w+)\}\}/g, (all, k) => (k in f ? f[k] || '-' : all))];
    })
    .join('\n');
}
