// Links between landlords, properties and tenancies, kept in sync on both sides
import { repo } from '../core/db.js';
import { save } from './lookups.js';

function patchList(r, id, key, value, add) {
  const row = repo.get(r, id);
  if (!row) return;
  const list = row[key] || [];
  if (add !== list.includes(value)) save(r, id, { [key]: add ? [value, ...list] : list.filter(x => x !== value) });
}
export const linkLandlord = (propertyId, landlordId, add) =>
  patchList('properties', propertyId, 'landlordIds', landlordId, add);
export const linkProperty = (landlordId, propertyId, add) =>
  patchList('landlords', landlordId, 'propertyIds', propertyId, add);

export function linkTenancy(propertyId, tenancyId, add, current = false) {
  patchList('properties', propertyId, 'tenancyIds', tenancyId, add);
  patchList('properties', propertyId, 'currentTenancies', tenancyId, add && current);
}
