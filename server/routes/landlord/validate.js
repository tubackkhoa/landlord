// Checks for what landlords send
import { today } from '../../core/format.js';
import { fail } from '../../core/http.js';

export const text = (v, label, { max = 200, required = false } = {}) => {
  if (v != null && typeof v !== 'string') fail(400, `${label} must be text`);
  const s = (v || '').trim();
  if (required && !s) fail(400, `${label} is required`);
  if (s.length > max) fail(400, `${label} is too long`);
  return s;
};

// Signing is done by typing the name that is shown
export const checkTypedName = req => {
  const norm = s => text(s, 'name').replace(/\s+/g, ' ').toLowerCase();
  if (norm(req.body?.name) !== norm(req.user.name)) fail(400, 'type your full name exactly as shown');
};
export const futureDate = (v, label) => {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    Number.isNaN(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    fail(400, `${label} is not a valid date`);
  if (v < today()) fail(400, `${label} is in the past`);
  return v;
};
