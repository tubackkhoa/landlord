// Rules of the tenancy and landlord forms, shared by the pages and the API (no imports, so both can load it).
export const DEPOSIT_SCHEMES = [
  'DPS Custodial',
  'DPS Insurance',
  'MyDeposits Custodial',
  'MyDeposits Insurance',
  'TDS Custodial',
  'TDS Insurance',
];

// The most a deposit can be: 5 weeks' rent, or 6 weeks' when the yearly rent is £50,000 or more (Tenant Fees Act 2019). Rounded down to the penny.
export const depositWeeks = monthlyRent => (monthlyRent * 12 >= 50000 ? 6 : 5);

export function maxDeposit(monthlyRent) {
  const pence = Math.round(+monthlyRent * 100);
  return pence > 0 ? Math.floor((pence * 12 * depositWeeks(+monthlyRent)) / 52) / 100 : '';
}

export const joinName = (...parts) =>
  parts
    .map(p => (p || '').trim())
    .filter(Boolean)
    .join(' ');

// Fields filled in from others (full name, deposit) follow them until someone types a different value.
export const follow = (value, oldAuto, newAuto) =>
  value == null || value === '' || value === oldAuto ? newAuto : value;

export const FREQUENCY = {
  weekly: 'Every week',
  fortnightly: 'Every two weeks',
  'every-four-weeks': 'Every four weeks',
  'every-calendar-month': 'Every calendar month',
};
const PER_YEAR = { weekly: 52, fortnightly: 26, 'every-four-weeks': 13, 'every-calendar-month': 12 };

export const monthlyRent = (amount, frequency) => Math.round((+amount * PER_YEAR[frequency] * 100) / 12) / 100;

export const RENT_DAYS = [
  'Last day of the month',
  'Last Friday of the month',
  ...Array.from({ length: 31 }, (_, i) => i + 1).map(
    n =>
      n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'),
  ),
];

// The kinds of tenancy an agent can add. Only assured tenancies follow the private renting rules of 1 May 2026
export const TYPES = {
  ASSURED: 'Assured Tenancy',
  AST: 'AST',
  COMPANY_LET: 'Corporate let',
  LICENCE: 'Licence',
  NON_AST: 'Non-AST',
  EXTERNAL: 'External tenancy',
};

// 6 to 18 letters, numbers, - . & / and spaces, not all the same character
export const goodReference = s =>
  /^[A-Za-z0-9\-.&/ ]{6,18}$/.test(s) && new Set(s.replace(/\s/g, '').toLowerCase()).size > 1;

// References usually ask for a yearly income of 30 times the monthly rent
export const affordable = yearlyIncome => Math.floor((+yearlyIncome || 0) / 30);

// How a rent is split between tenants: evenly, the odd pennies to the first ones, unless amounts were set
export function rentShares(rent, tenants) {
  const set = tenants.map(t => t.rentShare),
    pence = Math.round(rent * 100),
    n = tenants.length;
  return set.length && set.every(x => x != null) && set.reduce((a, x) => a + Math.round(x * 100), 0) === pence
    ? set
    : tenants.map((_, i) => (Math.floor(pence / n) + (i < pence % n ? 1 : 0)) / 100);
}

// A rent increase under section 13 (Form 4A): at least 2 months' notice, and once a year, not in the first year. Answers with what is wrong, or null
const plus = (day, months) => {
  const [y, m, d] = day.split('-').map(Number),
    last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
};
const weeks52 = day => new Date(Date.parse(day) + 364 * 864e5).toISOString().slice(0, 10);

export const FORM_4A = 'https://www.gov.uk/guidance/assured-tenancy-forms';

export function earliestNewRent({ type, startDate, lastIncrease, servedOn }) {
  if (!['ASSURED', 'AST'].includes(type)) return servedOn;
  return [plus(servedOn, 2), weeks52((lastIncrease || startDate).slice(0, 10))].sort().at(-1);
}

export const reviewProblem = x => {
  const first = earliestNewRent(x);
  return x.effectiveDate < first
    ? `The new rent can start on ${first.split('-').reverse().join('/')} at the earliest: tenants need 2 months' notice, and the rent can go up once a year, not in the first year`
    : null;
};

export const AML_STATUS = {
  requested: 'Requested',
  'in-progress': 'In progress',
  satisfactory: 'Satisfactory',
  unsatisfactory: 'Unsatisfactory',
  'attention-required': 'Action required',
  expired: 'Expired',
};

export const PROPERTY_TYPES = [
  'flat',
  'apartment',
  'maisonette',
  'bungalow',
  'cottage',
  'terraced house',
  'semi-detached house',
  'detached house',
  'other',
];

export const COUNTRIES = ['England', 'Wales', 'Scotland', 'Northern Ireland', 'Channel Islands', 'Isle of Man'];

// Rent protection claims, in the groups of the dashboard
export const CLAIM_GROUPS = {
  review: ['Incomplete claim submission', 'Review pending', 'Claim in review', 'Docs requested'],
  mediation: ['In mediation'],
  progress: [
    'Claim accepted',
    'Solicitor instructed',
    'Awaiting deductions',
    'Void period',
    'Payment plan agreed',
    'Recovery',
    'Unresponsive',
  ],
  done: ['Arrears cleared', 'Not referred', 'Resolved', 'Closed', 'Cancelled', 'Duplicate'],
};

export const CLAIM_STATUS = Object.values(CLAIM_GROUPS).flat();

export const SCHEDULE_STATUS = ['Missing', 'Submitted', 'Update required', 'Not required'];

export const claimGroup = c => Object.keys(CLAIM_GROUPS).find(k => CLAIM_GROUPS[k].includes(c.status));

export const needsSchedule = c => claimGroup(c) !== 'done' && ['Missing', 'Update required'].includes(c.rentSchedule);

// Terms of Business
export const FEE_FREQUENCY = [
  'One-off',
  'Weekly',
  'Fortnightly',
  'Monthly',
  'Quarterly',
  'Six monthly',
  'Yearly',
  'At each new let',
  'At renewal',
  'In line with rental payments',
];

export const FEE_TYPES = {
  percent: '% of rent',
  fixed: 'Fixed amount',
  weeks: 'Weeks of rent',
  months: 'Months of rent',
};

export const LETTING_RIGHTS = { sole: 'Sole agency', multi: 'Multi agency', none: 'Not applicable' };

export const CERTIFICATES = {
  eicr: 'Electrical certificate (EICR)',
  epc: 'Energy certificate (EPC)',
  gas: 'Gas safety certificate',
};
const pounds = n => '£' + (+n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const feeText = ({ type, amount }) =>
  `${type === 'percent' ? `${+amount}% of the rent` : type === 'fixed' ? pounds(amount) : `${+amount} ${+amount === 1 ? type.slice(0, -1) : type} of rent`}, including VAT`;

// Everything agreed besides the text, as [label, value] lines: what the landlord reads is what the agent previews
export function termsLines(x) {
  const d = x.details || {},
    day = v => v.split('-').reverse().join('/');
  return [
    ['Management fee', x.managementFee === 'None' ? 'None' : `${x.managementFee}, ${x.feeFrequency.toLowerCase()}`],
    d.setup && ['Set-up fee', `${feeText(d.setup)}, ${d.setup.frequency.toLowerCase()}`],
    d.initialRent != null && ['Initial rent', `${pounds(d.initialRent)} a month`],
    d.deposit != null && ['Security deposit', pounds(d.deposit)],
    d.vacantFrom && ['Empty from', day(d.vacantFrom)],
    d.readyFrom && ['Ready for new tenants from', day(d.readyFrom)],
    d.lettingRights && ['Agency', LETTING_RIGHTS[d.lettingRights]],
    typeof d.rentProtection === 'boolean' && [
      'Rent and legal protection',
      d.rentProtection ? 'The landlord wants it' : 'The landlord does not want it',
    ],
    ...Object.entries(CERTIFICATES)
      .filter(([k]) => d[k])
      .map(([k, label]) => [label, `Arranged by the ${d[k]}`]),
  ].filter(Boolean);
}
