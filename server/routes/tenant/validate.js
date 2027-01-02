// Checks for what tenants send
import { fail } from '../../core/http.js';

// ---------- validation ----------
export const obj = b => (b && typeof b === 'object' && !Array.isArray(b) ? b : fail(400, 'invalid request body'));
export const text = (v, label, { required = true, max = 80 } = {}) => {
  if (v == null || v === '') return required ? fail(400, `${label} is required`) : '';
  if (typeof v !== 'string') fail(400, `${label} is not valid`);
  const s = v.trim();
  if (!s && required) fail(400, `${label} is required`);
  return s.length > max ? fail(400, `${label} is too long`) : s;
};
export const phone = (v, required = true) => {
  const s = text(v, 'Phone number', { required, max: 25 });
  if (s && (!/^\+?[\d\s().-]+$/.test(s) || !/^\d{7,15}$/.test(s.replace(/\D/g, ''))))
    fail(400, 'Phone number is not valid');
  return s;
};
export const oneOf = (v, list, label) =>
  v == null || v === '' ? null : list.includes(v) ? v : fail(400, `${label} is not valid`);
const bool = (v, label) =>
  v == null ? false : typeof v === 'boolean' ? v : fail(400, `${label} must be true or false`);
export const yesNo = (v, question) => (typeof v === 'boolean' ? v : fail(400, `Answer the question: ${question}`));
export const count = (v, label, min, max) => {
  const n = v == null || v === '' ? NaN : Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : fail(400, `${label} must be a number from ${min} to ${max}`);
};
export const TITLES = ['Mr', 'Mrs', 'Ms', 'Miss', 'Mx', 'Dr'];
export const marketing = b => ({
  email: bool(b.email, 'email'),
  sms: bool(b.sms, 'sms'),
  phone: bool(b.phone, 'phone'),
});
export const guarantor = (b, req) => {
  const g = {
    title: oneOf(b.title, TITLES, 'Title'),
    firstName: text(b.firstName, 'First name'),
    lastName: text(b.lastName, 'Last name'),
    email: text(b.email, 'Email', { max: 200 }).toLowerCase(),
    phone: phone(b.phone, false),
  };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email)) fail(400, 'Email is not valid');
  if (g.email === req.user.email) fail(400, "The guarantor's email must be different from yours");
  return g;
};

// Signing is done by typing the name that is shown
export const typedName = (req, own) => {
  const norm = s => text(s, 'Name', { max: 200 }).replace(/\s+/g, ' ').toLowerCase(),
    name = own.contactDetails?.fullname || req.user.name;
  if (norm(req.body?.name) !== norm(name)) fail(400, 'Type your full name exactly as shown');
  return name;
};
