// What a tenancy is right now (worked out from its dates, never stored), and how it moves on by itself:
//   sign up -> referencing     when every tenant has finished their application
//   final signing -> all signed   when the landlords and tenants have signed
// The agent does the rest: referencing -> final signing, and executing the signed contract.
import { db, repo } from '../core/db.js';
import { today } from '../core/format.js';
import { update } from '../records/index.js';

export const startOf = t => (t.tenancy.startDate || '').slice(0, 10);

export const endOf = t => (t.tenancy.tenancyEndDate || t.tenancy.endDate || '').slice(0, 10);
const isRunning = t => t.tenancy.stage === 6 && startOf(t) <= today() && !(endOf(t) && endOf(t) < today());

// property.currentTenancies lists the tenancies that nobody has ended; the dates decide which of them are running today
export const runningIds = p =>
  repo
    .getMany('tenancies', p.currentTenancies)
    .filter(isRunning)
    .map(t => t.id);

export const withOccupancy = p => p && { ...p, currentTenancies: runningIds(p) };

export function currentTenancyIds() {
  const listed = new Set(repo.all('properties').flatMap(p => p.currentTenancies || []));
  return new Set(
    repo
      .all('tenancies')
      .filter(t => listed.has(t.id) && isRunning(t))
      .map(t => t.id),
  );
}

export const isEndingSoon = t => {
  const e = endOf(t),
    in60 = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
  return t.tenancy.stage === 6 && !!e && e >= today() && e <= in60;
};

// ---- policies ----
export const isActivePolicy = x =>
  x.policyStatus === 'approved' &&
  String(x.coverStartDate).slice(0, 10) <= today() &&
  String(x.coverEndDate).slice(0, 10) >= today();

export const withPolicyStatus = x =>
  x.policyStatus === 'approved' && String(x.coverEndDate).slice(0, 10) < today()
    ? { ...x, policyStatus: 'expired' }
    : x;

export function coverage() {
  // % of the properties in use that have cover today
  const props = repo.all('properties').filter(p => !p.archived),
    covered = new Set(
      repo
        .all('policies')
        .filter(isActivePolicy)
        .map(x => x.propertyId),
    );
  return props.length ? (100 * props.filter(p => covered.has(p.id)).length) / props.length : 0;
}

// ---- signing ----
export const agreementOf = t => (t.detail?.files || []).findLast(f => f.type === 'agreement');

export const canSignNow = t => t.tenancy.stage === 5 && !!agreementOf(t);

export const agentSigns = t =>
  t.detail?.main?.terms?.countersigner === 'agent' && t.tenancy.landlordSigningContract === false;
const landlordsSigned = x =>
  x.landlordSigningContract === false || x.contractSignedByLandlord || (x.landlords || []).every(l => l.signed);

export const hasSignature = t =>
  !!t.detail?.agentSignature ||
  (t.tenancy.landlords || []).some(l => l.signedAt) ||
  (t.detail?.tenants || []).some(x => x.signedAt);

// Call after a tenant or landlord did their part
export function moveOn(id) {
  const t = repo.get('tenancies', id),
    tenants = t.detail?.tenants || [],
    { stage } = t.tenancy;
  if (!tenants.length) return;
  if ([1, 2].includes(stage) && tenants.every(x => x.stage > 2)) update('tenancies', id, { stage: 3 });
  if (
    stage === 5 &&
    landlordsSigned(t.tenancy) &&
    (!agentSigns(t) || t.detail.agentSignature) &&
    tenants.every(x => x.allSigned)
  )
    update('tenancies', id, { stage: 7 });
}

// ---- what tenants and landlords filled in themselves (kv tenant_state:<tenant id>, landlord_state:<landlord id>) ----
export const tenantState = id => repo.kvGet(`tenant_state:${id}`) || {};

export const tenantSteps = t => [
  'yourDetails',
  ...((t.detail?.files || []).some(f => ['agreement', 'terms'].includes(f.type)) ? ['tenancyDocuments'] : []),
  ...((t.detail?.files || []).some(f => f.type === 'guide') ? ['tenancyGuide'] : []),
  'metadata',
  'marketingPreferences',
];

// Tenancies made here go through the whole flow; imported ones had their references and payments elsewhere
const isOurs = t => !!t.detail?.main?.addedBy;

// The first payment: the rent of the first period (as set, or one normal payment) and the deposit, less a holding deposit. Only once everyone, the landlord too, has signed: rent may not be asked for before that
export function moveInPayment(t) {
  const m = t.detail?.main || {},
    terms = m.terms || {},
    own = m.rentDetails?.paymentFrequency && m.rentDetails.amount?.amount,
    deposit = t.detail?.deposit?.amount || 0,
    holding = (m.holdingDepositTotalAmount?.amount ?? 0) / 100;
  const rent = terms.firstPayment > 0 ? terms.firstPayment : (own ?? m.monthlyRentalAmount?.amount ?? 0) / 100;
  return {
    rent,
    deposit,
    holding,
    dueOn: terms.firstPaymentDate || null,
    total: Math.max(0, Math.round((rent + deposit - holding) * 100) / 100),
    receivedAt: t.detail?.moveIn?.receivedAt || null,
  };
}

export const paymentDue = (t, x) => {
  const p = moveInPayment(t);
  return isOurs(t) && [6, 7].includes(t.tenancy.stage) && !!x.signedAt && !p.receivedAt && p.total > 0;
};

// The landlords who still have to sign the agreement. tenancy.landlords follows the order of the property's landlords
export const landlordsToSign = t =>
  !canSignNow(t) || t.tenancy.landlordSigningContract === false || t.tenancy.contractSignedByLandlord
    ? []
    : (repo.get('properties', t.property.id)?.landlordIds || [])
        .filter((id, i) => !t.tenancy.landlords?.[i]?.signed)
        .map(id => repo.get('landlords', id))
        .filter(Boolean);

// The law gives 30 days from receiving a deposit to protect it and tell the tenants how
export const depositDeadline = t =>
  t.detail?.moveIn?.receivedAt && t.detail.deposit?.amount > 0 && !t.detail.deposit.registeredDate
    ? new Date(Date.parse(t.detail.moveIn.receivedAt) + 30 * 864e5).toISOString().slice(0, 10)
    : null;

// The guide was changed after this tenant's application, and they have not signed the new one yet
export const guideWaits = (t, x) =>
  !!t.detail?.guideRevision && x.stage > 2 && tenantState(x.id).guideSigned?.fileId !== t.detail.guideRevision.fileId;

// What one tenant (a row of detail.tenants) has to do now, or null while they wait for the agent
export function nextStep(t, x) {
  const { stage } = t.tenancy;
  if (stage <= 4 && x.stage <= 2)
    return {
      key: 'application',
      title: 'Complete your tenancy application',
      text: 'There are a few things we need to know before your tenancy can go ahead.',
      to: `/tenant-application-preview/${x.id}`,
    };
  if (stage <= 4 && isOurs(t) && x.referencing?.required !== false && !tenantState(x.id).references?.submittedAt)
    return {
      key: 'references',
      title: 'Fill in your reference form',
      text: 'Your agent needs these details to check your references.',
      to: `/tenant-references/${x.id}`,
    };
  if (stage !== 6 && guideWaits(t, x))
    return {
      key: 'guide',
      title: 'Read and sign the new Tenancy Guide',
      text: 'Your agent has changed the guide.',
      to: `/tenant/${x.id}/guide`,
    };
  if (canSignNow(t) && !x.allSigned)
    return {
      key: 'sign',
      title: 'Sign your tenancy agreement',
      text: 'Read the agreement and sign it to go ahead.',
      to: `/tenant/${x.id}/sign`,
    };
  if (paymentDue(t, x))
    return {
      key: 'pay',
      title: 'Pay your first rent and deposit',
      text: 'See the amount and how to pay.',
      to: `/tenant_contract_signed/${x.id}`,
    };
  return null;
}

export function insuranceOf(propertyId) {
  for (const { data } of db.prepare("SELECT data FROM kv WHERE key LIKE 'landlord#_state:%' ESCAPE '#'").all()) {
    const x = JSON.parse(data).property?.[propertyId]?.llbc;
    if (x) return x;
  }
  return null;
}
