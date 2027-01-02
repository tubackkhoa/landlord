// Dates, money and addresses as the records store them or people read them

export const gbp = n => ({ currency: 'GBP', amount: Math.round(n * 100) });
export const uniq = a => [...new Set(a)];

export const lineAddr = a => ({
  line1: a.address1 || '',
  line2: a.address2 || '',
  line3: a.city || '',
  postcode: a.postcode || '',
  country: a.country || null,
  countryCode: null,
  countryCodeAlpha2: null,
});
export const shortAddress = p =>
  [p.address.address1, p.address.address2, p.address.city, p.address.postcode].filter(Boolean).join(', ');

export function splitName(name) {
  const p = name.trim().split(/\s+/);
  return { forename: p[0], middlename: p.slice(1, -1).join(' '), surname: p.length > 1 ? p.at(-1) : '' };
}

export const pounds = n =>
  '£' + (+n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const today = () => new Date().toISOString().slice(0, 10);
