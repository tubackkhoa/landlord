// Checks for what a request sends. Each one stops the request with a readable message.
import { fail } from './http.js';

export const isEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e || '');
export const need = (o, fields) => {
  for (const [k, label] of Object.entries(fields))
    if (o[k] == null || !String(o[k]).trim()) fail(400, `${label} is required`);
};

export const validDate = (v, label) => {
  if (
    v != null &&
    v !== '' &&
    (typeof v !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}/.test(v) ||
      isNaN(new Date(v)) ||
      new Date(v.slice(0, 10)).toISOString().slice(0, 10) !== v.slice(0, 10))
  )
    fail(400, `${label} is not a valid date`);
  return v || null;
};
export const oneOf = (v, list, label) => {
  if (!list.includes(v)) fail(400, `${label} must be one of: ${list.join(', ')}`);
};

export const checkId = id => {
  if (!/^\d{1,15}$/.test(String(id))) fail(400, 'id must be a whole number');
  return +id;
};

export const checkBody = b => {
  if (!b || typeof b !== 'object' || Array.isArray(b) || !Object.keys(b).length)
    fail(400, 'a JSON object with at least one field is required');
  return b;
};
