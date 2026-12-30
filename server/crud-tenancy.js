// Tenancy documents repeat the same facts in several places (tenancy, property, detail.main, detail.tenants).
// Clients send simple fields; this builds or updates every copy:
//   { propertyId, type, startDate, endDate, tenancyEndDate, stage, monthlyRent, deposit, holdingDeposit, depositProvider, depositRegisteredDate, isRenewal,
//     addedBy (agent id, only when creating; the signed-in user if left out),
//     tenants: [{ id?, title, forename, surname, email, phone, needsGuarantor }] }      (money in pounds)
import { db, repo } from './db.js';
import { fail, isEmail, lineAddr, validDate } from './crud.js';
import { DEPOSIT_SCHEMES } from '../src/lib/tenancy.js';

const FIELDS = ['propertyId', 'type', 'startDate', 'endDate', 'tenancyEndDate', 'stage', 'monthlyRent', 'deposit', 'holdingDeposit', 'depositProvider', 'depositRegisteredDate', 'isRenewal', 'tenants'];
const LEVEL = { MANAGED_AND_RENT_COLLECTION: 'managed-and-rent-collection', LET: 'let-only', RENT_COLLECTION: 'rent-collection' };
const TENANT_STAGE = { 1: 1, 2: 2, 3: 4, 4: 4, 5: 5, 7: 7, 6: 7 };
const ORDER = [1, 2, 3, 4, 5, 7, 6]; // draft, sign up, referencing x2, final signing, ready to execute, complete
const gbp = n => ({ currency: 'GBP', amount: Math.round(n * 100) });
const num = (v, label) => { if (v === '' || v == null || !(+v >= 0)) fail(400, `${label} must be a number`); return +v; };
const ordinal = n => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

function progress(stage) {
  const at = ORDER.indexOf(stage);
  const step = (from, until, statusReason) => ({ isApplicable: true, status: at >= ORDER.indexOf(until) ? 'complete' : at >= ORDER.indexOf(from) ? 'in-progress' : 'not-started', statusReason: at >= ORDER.indexOf(until) ? null : statusReason });
  return { tenantSignUp: step(1, 3, stage === 1 ? 'notSent' : 'waitingForTenants'), landlordOffer: { isApplicable: false }, referencing: step(3, 5, 'inProgress'), deposit: { isApplicable: false }, finalSigning: step(5, 7, 'waitingForSignatures'), execute: step(7, 6, 'readyToExecute') };
}
const nextTenantId = () => repo.nextId('tenant', db.prepare(`SELECT max(json_extract(j.value, '$.id')) n FROM tenancies t, json_each(t.data, '$.detail.tenants') j`).get().n || 0);

// Moving back to an earlier stage clears the signatures; moving on keeps when they were made
const signature = (done, x) => ({ allSigned: done, signedAt: (done && x?.signedAt) || undefined });

function buildTenants(list, prev, { rent, deposit, holding, stage, stageChanged }) {
  if (!Array.isArray(list)) fail(400, 'Tenants must be a list');
  const emails = new Set();
  const str = v => { if (typeof v === 'object') fail(400, 'Tenant details must be text'); return String(v).trim(); };
  return list.map((t, i) => {
    if (!t || typeof t !== 'object') fail(400, `Tenant ${i + 1} is not valid`);
    const old = t.id != null ? prev.find(x => x.id === +t.id) || fail(400, `Tenant ${t.id} is not on this tenancy`) : null;
    const o = old?.contactDetails || {};
    const forename = str(t.forename ?? o.forename ?? ''), surname = str(t.surname ?? o.surname ?? ''), email = str(t.email ?? old?.email ?? '');
    if (!forename || !surname) fail(400, `Tenant ${i + 1}: first and last name are required`);
    if (!isEmail(email)) fail(400, `Tenant ${i + 1}: a valid email is required`);
    if (emails.has(email.toLowerCase())) fail(400, `Two tenants have the email ${email}`); emails.add(email.toLowerCase());
    const renamed = forename !== o.forename || surname !== o.surname; const middlename = o.middlename || '';
    const fullname = renamed ? [forename, middlename, surname].filter(Boolean).join(' ') : o.fullname;
    const done = stage === 6 || stage === 7;
    return {
      created: new Date().toISOString(), dob: null, payment: {}, state: { status: null, products: [] }, accountCreated: false, referencing: { required: true, product: null, sections: null }, isStudent: false, guarantor: null, companyName: null, balanceToPay: 0,
      ...old, id: old?.id ?? nextTenantId(), email, rent, securityDeposit: deposit, holdingDeposit: holding, needsGuarantor: t.needsGuarantor != null ? !!t.needsGuarantor : old?.needsGuarantor ?? false,
      stage: !old || stageChanged ? TENANT_STAGE[stage] : old.stage, ...(!old || stageChanged ? signature(done, old) : {}),
      contactDetails: { ...o, title: t.title ?? o.title ?? '', forename, middlename, surname, salutation: renamed ? fullname : o.salutation, fullname, phone: str(t.phone ?? o.phone ?? ''), address: o.address || {} },
    };
  });
}

// The agent record of a signed-in user: records are numbered by agent id, sign-ins by user id.
export const agentOf = user => repo.all('agents').find(a => String(a.user_id) === String(user?.id));
// Who added the tenancy: the signed-in agent, unless the form names a colleague.
function addedBy(id, user) {
  const a = id ? repo.get('agents', id) : agentOf(user);
  if (id && !a) fail(400, 'Added by: choose an existing user');
  const agentId = a ? +(a.agent_id || a.id) : null;
  return { agentId, agentConsultantId: agentId, addedBy: { id: a?.id ?? null, name: (a?.fullname || user?.name || 'Agent').replace(/\s+/g, ' '), at: new Date().toISOString() } };
}

export function buildTenancy(b, prev, prop, user) {
  const company = repo.kvGet('company');
  if (!FIELDS.some(k => k in b)) fail(400, `Send at least one of: ${FIELDS.join(', ')}`);
  const pt = prev?.tenancy || {}, pd = prev?.detail || {}, pm = pd.main || {};
  const day = v => v?.slice(0, 10) || null;
  const pick = (k, old) => (k in b ? b[k] : old);
  const startDate = day(validDate(pick('startDate', pt.startDate), 'Start date')) || fail(400, 'Start date is required');
  const endDate = day(validDate(pick('endDate', pt.endDate), 'End date')), tenancyEndDate = day(validDate(pick('tenancyEndDate', pt.tenancyEndDate), 'Tenancy end date'));
  if (('startDate' in b || 'endDate' in b || 'tenancyEndDate' in b) && [endDate, tenancyEndDate].some(d => d && d <= startDate)) fail(400, 'End date must be after the start date');
  const type = pick('type', pt.type || 'ASSURED'); if (!['AST', 'ASSURED'].includes(type)) fail(400, 'Type must be AST or ASSURED');
  const stage = +pick('stage', pt.stage || 1); if (!ORDER.includes(stage)) fail(400, 'Stage is not valid');
  const stageChanged = stage !== pt.stage;
  const oldRent = pm.monthlyRentalAmount ? pm.monthlyRentalAmount.amount / 100 : null;
  const rent = 'monthlyRent' in b || !prev ? num(b.monthlyRent, 'Monthly rent') : oldRent;
  const deposit = 'deposit' in b ? num(b.deposit || 0, 'Deposit') : pd.deposit?.amount ?? 0;
  if (b.depositProvider && b.depositProvider !== pd.deposit?.provider && !DEPOSIT_SCHEMES.includes(b.depositProvider)) fail(400, `Deposit held with must be one of: ${DEPOSIT_SCHEMES.join(', ')}`);
  const holding = 'holdingDeposit' in b ? num(b.holdingDeposit || 0, 'Holding deposit') : (pm.holdingDepositTotalAmount?.amount ?? 0) / 100;
  const oldTenants = pd.tenants || [];
  const touched = !prev || 'tenants' in b || stageChanged || 'monthlyRent' in b || 'deposit' in b || 'holdingDeposit' in b;
  const list = 'tenants' in b ? b.tenants : oldTenants.map(t => ({ id: t.id }));
  const tenants = !touched ? oldTenants : 'tenants' in b || !prev
    ? buildTenants(list || [], oldTenants, { rent, deposit, holding, stage, stageChanged })
    : oldTenants.map(t => ({ ...t, ...('monthlyRent' in b && { rent }), ...('deposit' in b && { securityDeposit: deposit }), ...('holdingDeposit' in b && { holdingDeposit: holding }), ...(stageChanged && { stage: TENANT_STAGE[stage], ...signature(stage === 6 || stage === 7, t) }) }));
  if (stage !== 1 && !tenants.length && (!prev || 'tenants' in b || stageChanged) && !(prev && !oldTenants.length && pt.tenants?.length)) fail(400, 'Add at least one tenant before moving past draft');
  const moved = !prev || prev.property.id !== prop.id, address = lineAddr(prop.address);
  const signed = stage === 6 || stage === 7;
  const serviceLevel = moved ? LEVEL[prop.serviceLevel] : pt.serviceLevel;
  return {
    ...prev,
    tenancy: {
      companyId: company.id, ums: { enabled: true, moveOutExistsWithinWindow: false, canCreateMoveOut: false }, landlordSigningContract: true, offerLetter: { enabled: false, signed: false }, moveInMoniesPaymentMethod: 'external', room: null, isAssuredTenancyTransition: false,
      ...pt, type, startDate, endDate, tenancyEndDate, stage, serviceLevel, isRenewal: !!pick('isRenewal', pt.isRenewal),
      contractSignedByLandlord: stageChanged ? signed : pt.contractSignedByLandlord,
      landlords: moved ? (prop.landlordIds || []).map(() => ({ signed })) : stageChanged ? (pt.landlords || []).map(l => ({ ...l, signed, signedAt: (signed && l.signedAt) || undefined })) : pt.landlords,
      tenants: !touched || (!tenants.length && pt.tenants?.length) ? pt.tenants : tenants.map(t => ({ stage: t.stage, needsGuarantor: t.needsGuarantor, guarantor: t.guarantor, moveInMoniesStatus: 'notApplicable' })),
    },
    property: moved ? { address: { ...prop.address }, id: prop.id, url: `/api/v2/company/${company.id}/property/${prop.id}`, companyId: company.id, archived: !!prop.archived, companyName: company.name, lastTenancyId: null, lastTenancy: null, score: null } : prev.property,
    detail: {
      ...pd,
      main: {
        specialConditions: [], additionalClauses: [], customClauses: [], petsAllowed: false, rentCollection: { enabled: false }, rentProtection: { eligible: true }, standingOrderReference: `T${prop.id}`,
        ...pm, ...(!prev && addedBy(b.addedBy, user)), startDate, rollingEndDate: endDate, tenancyType: type, tenancyStage: stage, isRenewal: !!pick('isRenewal', pt.isRenewal),
        ...((!prev || 'holdingDeposit' in b) && { holdingDepositTotalAmount: gbp(holding) }),
        ...(rent != null && { monthlyRentalAmount: gbp(rent), annualRentalAmount: gbp(rent * 12) }),
        ...(('startDate' in b && startDate !== day(pt.startDate)) || !prev || 'monthlyRent' in b ? { rentDetails: { paymentFrequency: 'every-calendar-month', week: null, dayOfWeek: null, dayOfMonth: ordinal(+startDate.slice(8)), ...('startDate' in b ? {} : pm.rentDetails), amount: gbp(rent ?? 0) } } : {}),
        ...(moved && { address, propertyId: prop.id, primaryLandlordId: prop.landlordIds?.[0] ?? null, serviceLevelType: { MANAGED_AND_RENT_COLLECTION: 'fully-managed', LET: 'let-only', RENT_COLLECTION: 'rent-collection' }[prop.serviceLevel] }),
        ...(touched && (tenants.length || !prev || 'tenants' in b) && { tenants: tenants.map(t => ({ id: t.id, name: t.contactDetails.fullname, email: t.email })) }),
      },
      tenants,
      deposit: { type: 'TRADITIONAL', holder: 'Agent', provider: 'DPS Custodial', registeredDate: null, ...pd.deposit, amount: deposit, ...(b.depositProvider && { provider: b.depositProvider }), ...('depositRegisteredDate' in b && { registeredDate: day(validDate(b.depositRegisteredDate, 'Deposit protected on')) }) },
      progress: stageChanged || !pd.progress ? progress(stage) : pd.progress,
    },
  };
}
