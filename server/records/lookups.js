// Small helpers shared by the rules of each resource
import { repo } from '../core/db.js';
import { uniq } from '../core/format.js';
import { fail } from '../core/http.js';

export const company = () => {
  const c = repo.kvGet('company');
  return { id: c.id, name: c.name };
};
export const idList = (v, resource, label) => {
  if (!Array.isArray(v)) fail(400, `${label} must be a list`);
  return uniq(v.map(Number)).map(id => {
    if (!Number.isInteger(id) || !repo.get(resource, id)) fail(400, `${label}: ${id} does not exist`);
    return id;
  });
};

// The record a form refers to
export const existing = (resource, id, what) =>
  (/^\d+$/.test(String(id ?? '')) && repo.get(resource, id)) || fail(400, `Choose an existing ${what}`);
export const property = id => existing('properties', id, 'property');
export const save = (r, id, patch) => repo.update(r, id, patch);
export const where = (r, fn) => repo.all(r).filter(fn);

export const SERVICE_LEVELS = ['MANAGED_AND_RENT_COLLECTION', 'LET', 'RENT_COLLECTION'],
  CERTIFICATE_BY = ['agent', 'landlord'];
