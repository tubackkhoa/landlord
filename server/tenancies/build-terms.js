// What the agreement says besides the rent, from the form fields (build.js)
import { goodReference, RENT_DAYS } from '../../shared/tenancy.js';
import { fail } from '../core/http.js';
import { validDate } from '../core/validate.js';

export const num = (v, label) => {
  if (v === '' || v == null || !(+v >= 0)) fail(400, `${label} must be a number`);
  return +v;
};

const words = (v, label, max) => {
  if (v != null && typeof v !== 'string' && typeof v !== 'number') fail(400, `${label} must be text`);
  const s = String(v ?? '').trim();
  return s.length > max ? fail(400, `${label} is too long`) : s;
};
const list = (v, label, one) =>
  Array.isArray(v)
    ? v.length > 50
      ? fail(400, `Too many ${label}`)
      : v.map(one).filter(Boolean)
    : fail(400, `${label} must be a list`);
const clause = label => x => {
  const description = words(x?.description, label, 5000),
    title = words(x?.title, label, 200);
  if (title && !description) fail(400, `Write the text of “${title}”`);
  return description && { ...(title && { title }), description };
};

// What the agreement says besides the rent: only the fields that were sent change
export function termsOf(b, pm) {
  const main = {},
    deposit = {},
    t = {},
    day = b.rentDay || null;
  if (day && !RENT_DAYS.includes(day)) fail(400, 'Choose the day rent is paid');
  if ('standingOrderReference' in b) {
    const r = words(b.standingOrderReference, 'Payment reference', 18);
    if (r && !goodReference(r))
      fail(400, 'Payment reference: 6 to 18 letters, numbers, spaces or - . & /, and not all the same');
    if (r) main.standingOrderReference = r;
  }
  if ('firstPayment' in b)
    t.firstPayment = b.firstPayment === '' || b.firstPayment == null ? null : num(b.firstPayment, 'First payment');
  for (const [k, label] of [
    ['firstPaymentDate', 'First rent payment on'],
    ['holdingDepositDeadline', 'Holding deposit deadline'],
  ])
    if (k in b) t[k] = validDate(b[k], label)?.slice(0, 10) || null;
  if ('countersigner' in b)
    t.countersigner = ['agent', 'landlord'].includes(b.countersigner)
      ? b.countersigner
      : fail(400, 'Choose who signs for the landlord');
  if ('billsManaged' in b) t.billsManaged = b.billsManaged === true;
  if ('billsNote' in b) t.billsNote = words(b.billsNote, 'Bills', 1000);
  if ('petsAllowed' in b) main.petsAllowed = b.petsAllowed === true;
  if ('clauses' in b) main.additionalClauses = list(b.clauses, 'Clauses', clause('Clause'));
  if ('specialConditions' in b)
    main.specialConditions = list(b.specialConditions, 'Special conditions', clause('Special condition'));
  if ('occupiers' in b) main.occupiers = list(b.occupiers, 'Permitted occupiers', x => words(x, 'Occupier', 200));
  if (Object.keys(t).length) main.terms = { ...pm.terms, ...t };
  if ('depositType' in b)
    deposit.type = ['TRADITIONAL', 'ALTERNATIVE', 'NONE'].includes(b.depositType)
      ? b.depositType
      : fail(400, 'Choose the kind of deposit');
  if ('depositHolder' in b)
    deposit.holder = ['Agent', 'Landlord'].includes(b.depositHolder)
      ? b.depositHolder
      : fail(400, 'Choose who holds the deposit');
  return { main, deposit, day };
}
