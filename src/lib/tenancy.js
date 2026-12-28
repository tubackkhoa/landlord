// Rules of the tenancy and landlord forms, shared by the pages and the API (no imports, so both can load it).

export const DEPOSIT_SCHEMES = ['DPS Custodial', 'DPS Insurance', 'MyDeposits Custodial', 'MyDeposits Insurance', 'TDS Custodial', 'TDS Insurance'];

// The most a deposit can be: 5 weeks' rent, or 6 weeks' when the yearly rent is £50,000 or more (Tenant Fees Act 2019). Rounded down to the penny.
export const depositWeeks = monthlyRent => (monthlyRent * 12 >= 50000 ? 6 : 5);
export function maxDeposit(monthlyRent) {
  const pence = Math.round(+monthlyRent * 100);
  return pence > 0 ? Math.floor((pence * 12 * depositWeeks(+monthlyRent)) / 52) / 100 : '';
}

export const joinName = (...parts) => parts.map(p => (p || '').trim()).filter(Boolean).join(' ');

// Fields filled in from others (full name, deposit) follow them until someone types a different value.
export const follow = (value, oldAuto, newAuto) => (value == null || value === '' || value === oldAuto ? newAuto : value);
