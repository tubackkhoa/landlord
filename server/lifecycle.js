// What a tenancy is right now (worked out from its dates, never stored), and how it moves on by itself:
//   sign up -> referencing     when every tenant has finished their application
//   final signing -> all signed   when the landlords and tenants have signed
// The agent does the rest: referencing -> final signing, and executing the signed contract.
import { db, repo } from './db.js';
import { update } from './crud.js';

export const today = () => new Date().toISOString().slice(0, 10);
export const startOf = t => (t.tenancy.startDate || '').slice(0, 10);
export const endOf = t => (t.tenancy.tenancyEndDate || t.tenancy.endDate || '').slice(0, 10);
const isRunning = t => t.tenancy.stage === 6 && startOf(t) <= today() && !(endOf(t) && endOf(t) < today());

// property.currentTenancies lists the tenancies that nobody has ended; the dates decide which of them are running today
export const runningIds = p => repo.getMany('tenancies', p.currentTenancies).filter(isRunning).map(t => t.id);
export const withOccupancy = p => p && { ...p, currentTenancies: runningIds(p) };
export function currentTenancyIds() {
  const listed = new Set(repo.all('properties').flatMap(p => p.currentTenancies || []));
  return new Set(repo.all('tenancies').filter(t => listed.has(t.id) && isRunning(t)).map(t => t.id));
}
export const isEndingSoon = t => { const e = endOf(t), in60 = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10); return t.tenancy.stage === 6 && !!e && e >= today() && e <= in60; };

// ---- policies ----
export const isActivePolicy = x => x.policyStatus === 'approved' && String(x.coverStartDate).slice(0, 10) <= today() && String(x.coverEndDate).slice(0, 10) >= today();
export const withPolicyStatus = x => (x.policyStatus === 'approved' && String(x.coverEndDate).slice(0, 10) < today() ? { ...x, policyStatus: 'expired' } : x);
export function coverage() { // % of the properties in use that have cover today
  const props = repo.all('properties').filter(p => !p.archived), covered = new Set(repo.all('policies').filter(isActivePolicy).map(x => x.propertyId));
  return props.length ? (100 * props.filter(p => covered.has(p.id)).length) / props.length : 0;
}

// ---- signing ----
export const agreementOf = t => (t.detail?.files || []).findLast(f => f.type === 'agreement');
export const canSignNow = t => t.tenancy.stage === 5 && !!agreementOf(t);
const landlordsSigned = x => x.landlordSigningContract === false || x.contractSignedByLandlord || (x.landlords || []).every(l => l.signed);
export const hasSignature = t => (t.tenancy.landlords || []).some(l => l.signedAt) || (t.detail?.tenants || []).some(x => x.signedAt);

// Call after a tenant or landlord did their part
export function moveOn(id) {
  const t = repo.get('tenancies', id), tenants = t.detail?.tenants || [], { stage } = t.tenancy;
  if (!tenants.length) return;
  if ([1, 2].includes(stage) && tenants.every(x => x.stage > 2)) update('tenancies', id, { stage: 3 });
  if (stage === 5 && landlordsSigned(t.tenancy) && tenants.every(x => x.allSigned)) update('tenancies', id, { stage: 7 });
}

// ---- what tenants and landlords filled in themselves (kv tenant_state:<tenant id>, landlord_state:<landlord id>) ----
export const tenantState = id => repo.kvGet(`tenant_state:${id}`) || {};
export const tenantSteps = t => ['yourDetails', ...(agreementOf(t) ? ['tenancyDocuments'] : []), ...((t.detail?.files || []).some(f => f.type === 'guide') ? ['tenancyGuide'] : []), 'metadata', 'marketingPreferences'];
export function insuranceOf(propertyId) {
  for (const { data } of db.prepare("SELECT data FROM kv WHERE key LIKE 'landlord#_state:%' ESCAPE '#'").all()) { const x = JSON.parse(data).property?.[propertyId]?.llbc; if (x) return x; }
  return null;
}
