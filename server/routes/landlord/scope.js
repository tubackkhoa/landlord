// What the signed-in landlord may see: always looked up through their own landlord ids
import { repo } from '../../core/db.js';
import { fail } from '../../core/http.js';

export const captured = () => repo.kvGet('landlord') || {};
const stateKey = req => 'landlord_state:' + req.user.id;
export const state = req => repo.kvGet(stateKey(req)) || {};
export const setState = (req, patch) => repo.kvSet(stateKey(req), { ...state(req), ...patch });

export const iso = d => (d ? String(d).slice(0, 10) + 'T00:00:00+00:00' : null);
export const gbp = amount => ({ currency: 'GBP', amount: Math.round(amount || 0) });
export const mgmt = s =>
  /managed/i.test(s || '') ? 'fullyManaged' : /rent.?collection/i.test(s || '') ? 'rentCollection' : 'letOnly';
export const toAddress = (a = {}) => ({
  line1: a.address1 ?? a.line1 ?? '',
  line2: a.address2 ?? a.line2 ?? '',
  line3: a.city ?? a.line3 ?? '',
  postcode: a.postcode ?? '',
  country: a.country ?? null,
});

// ---------- lookups (always through the signed-in landlord's ids) ----------
export const myLandlords = req => repo.getMany('landlords', req.user.landlordIds);

export function myProperties(req) {
  const linked = new Set(myLandlords(req).flatMap(l => l.propertyIds || []));
  return repo
    .all('properties')
    .filter(
      p => !p.archived && ((p.landlordIds || []).some(id => req.user.landlordIds.includes(+id)) || linked.has(p.id)),
    );
}
export const landlordIdFor = (req, p) =>
  req.user.landlordIds.find(id => (p.landlordIds || []).map(Number).includes(id)) ??
  myLandlords(req).find(l => (l.propertyIds || []).includes(p.id))?.id;
export const myProperty = req =>
  myProperties(req).find(p => p.id === +req.params.id) || fail(404, 'property not found');
export const capturedFor = (req, id) => {
  const c = captured();
  return c.properties?.some(p => p.id === id && req.user.landlordIds.includes(p.landlordId)) ? c.property?.[id] : null;
};
