// Tenancy documents repeat the same facts in several places (tenancy, property, detail.main, detail.tenants).
// Clients send simple fields; this builds or updates every copy:
//   { propertyId, type, startDate, endDate, tenancyEndDate, stage, monthlyRent, deposit, holdingDeposit, depositProvider, depositRegisteredDate, isRenewal,
//     addedBy (agent id, only when creating; the signed-in user if left out),
//     tenants: [{ id?, title, forename, surname, email, phone, needsGuarantor }] }      (money in pounds)
import { DEPOSIT_SCHEMES, FREQUENCY, goodReference, monthlyRent, TYPES } from '../../shared/tenancy.js';
import { repo } from '../core/db.js';
import { gbp, lineAddr } from '../core/format.js';
import { fail } from '../core/http.js';
import { validDate } from '../core/validate.js';
import { buildTenants, signature, TENANT_STAGE } from './build-tenants.js';
import { num, termsOf } from './build-terms.js';
import { agreementOf, hasSignature } from './lifecycle.js';

const FIELDS = [
  'propertyId',
  'type',
  'startDate',
  'endDate',
  'tenancyEndDate',
  'stage',
  'monthlyRent',
  'deposit',
  'holdingDeposit',
  'depositProvider',
  'depositRegisteredDate',
  'isRenewal',
  'tenants',
  'rentAmount',
  'rentFrequency',
  'rentDay',
  'standingOrderReference',
  'firstPayment',
  'firstPaymentDate',
  'holdingDepositDeadline',
  'depositType',
  'depositHolder',
  'countersigner',
  'billsManaged',
  'billsNote',
  'petsAllowed',
  'clauses',
  'specialConditions',
  'occupiers',
];
const LEVEL = {
  MANAGED_AND_RENT_COLLECTION: 'managed-and-rent-collection',
  LET: 'let-only',
  RENT_COLLECTION: 'rent-collection',
};
const ORDER = [1, 2, 3, 4, 5, 7, 6]; // draft, sign up, referencing x2, final signing, ready to execute, complete
const ordinal = n =>
  n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

function progress(stage) {
  const at = ORDER.indexOf(stage);
  const step = (from, until, statusReason) => ({
    isApplicable: true,
    status: at >= ORDER.indexOf(until) ? 'complete' : at >= ORDER.indexOf(from) ? 'in-progress' : 'not-started',
    statusReason: at >= ORDER.indexOf(until) ? null : statusReason,
  });
  return {
    tenantSignUp: step(1, 3, stage === 1 ? 'notSent' : 'waitingForTenants'),
    landlordOffer: { isApplicable: false },
    referencing: step(3, 5, 'inProgress'),
    deposit: { isApplicable: false },
    finalSigning: step(5, 7, 'waitingForSignatures'),
    execute: step(7, 6, 'readyToExecute'),
  };
}

// The agent record of a signed-in user: records are numbered by agent id, sign-ins by user id.
export const agentOf = user => repo.all('agents').find(a => String(a.user_id) === String(user?.id));

// Who added the tenancy: the signed-in agent, unless the form names a colleague.
function addedBy(id, user) {
  const a = id ? repo.get('agents', id) : agentOf(user);
  if (id && !a) fail(400, 'Added by: choose an existing user');
  const agentId = a ? +(a.agent_id || a.id) : null;
  return {
    agentId,
    agentConsultantId: agentId,
    addedBy: {
      id: a?.id ?? null,
      name: (a?.fullname || user?.name || 'Agent').replace(/\s+/g, ' '),
      at: new Date().toISOString(),
    },
  };
}

export function buildTenancy(b, prev, prop, user) {
  if (!prev && 'countersigner' in b && !b.countersigner) {
    // as set on the landlords' pages
    const { countersigner: _, ...rest } = b,
      owners = repo.getMany('landlords', prop.landlordIds);
    b = owners.length && owners.every(l => l.detail?.signForLandlord) ? { ...rest, countersigner: 'agent' } : rest;
  }
  if (
    prev &&
    'countersigner' in b &&
    b.countersigner !== (prev.detail?.main?.terms?.countersigner || 'landlord') &&
    agreementOf(prev) &&
    hasSignature(prev)
  )
    fail(409, 'People have already signed, so who signs for the landlord can no longer change');
  const company = repo.kvGet('company');
  if (!FIELDS.some(k => k in b)) fail(400, `Send at least one of: ${FIELDS.join(', ')}`);
  const pt = prev?.tenancy || {},
    pd = prev?.detail || {},
    pm = pd.main || {};
  const day = v => v?.slice(0, 10) || null;
  const pick = (k, old) => (k in b ? b[k] : old);
  const startDate =
    day(validDate(pick('startDate', pt.startDate), 'Start date')) || fail(400, 'Start date is required');
  const endDate = day(validDate(pick('endDate', pt.endDate), 'End date')),
    tenancyEndDate = day(validDate(pick('tenancyEndDate', pt.tenancyEndDate), 'Tenancy end date'));
  if (
    ('startDate' in b || 'endDate' in b || 'tenancyEndDate' in b) &&
    [endDate, tenancyEndDate].some(d => d && d <= startDate)
  )
    fail(400, 'End date must be after the start date');
  const type = pick('type', pt.type || 'ASSURED');
  if (!Object.hasOwn(TYPES, type) && type !== pt.type)
    fail(400, `Type must be one of: ${Object.keys(TYPES).join(', ')}`);
  const stage = +pick('stage', pt.stage || 1);
  if (!ORDER.includes(stage)) fail(400, 'Stage is not valid');
  const stageChanged = stage !== pt.stage;
  const oldRent = pm.monthlyRentalAmount ? pm.monthlyRentalAmount.amount / 100 : null;
  // the rent as it is paid (every week, every month...). Everything else counts per month
  const frequency = pick('rentFrequency', pm.rentDetails?.paymentFrequency) || 'every-calendar-month';
  if (!Object.hasOwn(FREQUENCY, frequency)) fail(400, 'Choose how often rent is paid');
  if ('rentFrequency' in b && !('rentAmount' in b)) fail(400, 'Send the rent amount with how often it is paid');
  if ('rentAmount' in b) b = { ...b, monthlyRent: monthlyRent(num(b.rentAmount, 'Rent'), frequency) };
  else if ('monthlyRent' in b && frequency !== 'every-calendar-month')
    fail(400, 'Send rentAmount: this rent is not paid monthly');
  const rent = 'monthlyRent' in b || !prev ? num(b.monthlyRent, 'Monthly rent') : oldRent,
    paid = 'rentAmount' in b ? +b.rentAmount : rent;
  const terms = termsOf(b, pm);
  const deposit = 'deposit' in b ? num(b.deposit || 0, 'Deposit') : (pd.deposit?.amount ?? 0);
  if (b.depositProvider && b.depositProvider !== pd.deposit?.provider && !DEPOSIT_SCHEMES.includes(b.depositProvider))
    fail(400, `Deposit held with must be one of: ${DEPOSIT_SCHEMES.join(', ')}`);
  const holding =
    'holdingDeposit' in b
      ? num(b.holdingDeposit || 0, 'Holding deposit')
      : (pm.holdingDepositTotalAmount?.amount ?? 0) / 100;
  const oldTenants = pd.tenants || [];
  const touched =
    !prev || 'tenants' in b || stageChanged || 'monthlyRent' in b || 'deposit' in b || 'holdingDeposit' in b;
  const list = 'tenants' in b ? b.tenants : oldTenants.map(t => ({ id: t.id }));
  const tenants = !touched
    ? oldTenants
    : 'tenants' in b || !prev
      ? buildTenants(list || [], oldTenants, { rent, deposit, holding, stage, stageChanged })
      : oldTenants.map(t => ({
          ...t,
          ...('monthlyRent' in b && { rent }),
          ...('deposit' in b && { securityDeposit: deposit }),
          ...('holdingDeposit' in b && { holdingDeposit: holding }),
          ...(stageChanged && { stage: TENANT_STAGE[stage], ...signature(stage === 6 || stage === 7, t) }),
        }));
  if (
    stage !== 1 &&
    type !== 'EXTERNAL' &&
    !tenants.length &&
    (!prev || 'tenants' in b || stageChanged) &&
    !(prev && !oldTenants.length && pt.tenants?.length)
  )
    fail(400, 'Add at least one tenant before moving past draft');
  const moved = !prev || prev.property.id !== prop.id,
    address = lineAddr(prop.address);
  const signed = stage === 6 || stage === 7;
  const serviceLevel = moved ? LEVEL[prop.serviceLevel] : pt.serviceLevel;
  return {
    ...prev,
    tenancy: {
      companyId: company.id,
      ums: { enabled: true, moveOutExistsWithinWindow: false, canCreateMoveOut: false },
      landlordSigningContract: true,
      offerLetter: { enabled: false, signed: false },
      moveInMoniesPaymentMethod: 'external',
      room: null,
      isAssuredTenancyTransition: false,
      ...pt,
      type,
      startDate,
      endDate,
      tenancyEndDate,
      stage,
      serviceLevel,
      isRenewal: !!pick('isRenewal', pt.isRenewal),
      ...('countersigner' in b && { landlordSigningContract: b.countersigner !== 'agent' }),
      contractSignedByLandlord: stageChanged ? signed : pt.contractSignedByLandlord,
      landlords: moved
        ? (prop.landlordIds || []).map(() => ({ signed }))
        : stageChanged
          ? (pt.landlords || []).map(l => ({ ...l, signed, signedAt: (signed && l.signedAt) || undefined }))
          : pt.landlords,
      tenants:
        !touched || (!tenants.length && pt.tenants?.length)
          ? pt.tenants
          : tenants.map(t => ({
              stage: t.stage,
              needsGuarantor: t.needsGuarantor,
              guarantor: t.guarantor,
              moveInMoniesStatus: 'notApplicable',
            })),
    },
    property: moved
      ? {
          address: { ...prop.address },
          id: prop.id,
          url: `/api/v2/company/${company.id}/property/${prop.id}`,
          companyId: company.id,
          archived: !!prop.archived,
          companyName: company.name,
          lastTenancyId: null,
          lastTenancy: null,
          score: null,
        }
      : prev.property,
    detail: {
      ...pd,
      main: {
        specialConditions: [],
        additionalClauses: [],
        customClauses: [],
        petsAllowed: false,
        rentCollection: { enabled: false },
        rentProtection: { eligible: true },
        standingOrderReference: goodReference(prop.detail?.soReference || '') ? prop.detail.soReference : `T${prop.id}`,
        ...pm,
        ...(!prev && addedBy(b.addedBy, user)),
        startDate,
        rollingEndDate: endDate,
        tenancyType: type,
        tenancyStage: stage,
        isRenewal: !!pick('isRenewal', pt.isRenewal),
        ...((!prev || 'holdingDeposit' in b) && { holdingDepositTotalAmount: gbp(holding) }),
        ...(rent != null && { monthlyRentalAmount: gbp(rent), annualRentalAmount: gbp(rent * 12) }),
        ...(('startDate' in b && startDate !== day(pt.startDate)) || !prev || 'monthlyRent' in b
          ? {
              rentDetails: {
                week: null,
                dayOfWeek: null,
                dayOfMonth: ordinal(+startDate.slice(8)),
                ...('startDate' in b && !pm.rentDetails?.chosen ? {} : pm.rentDetails),
                paymentFrequency: frequency,
                amount: gbp(paid ?? 0),
              },
            }
          : {}),
        ...terms.main,
        ...(terms.day && {
          rentDetails: {
            ...pm.rentDetails,
            dayOfMonth: terms.day,
            paymentFrequency: frequency,
            amount: gbp(paid ?? 0),
            chosen: true,
          },
        }),
        ...(moved && {
          address,
          propertyId: prop.id,
          primaryLandlordId: prop.landlordIds?.[0] ?? null,
          serviceLevelType: {
            MANAGED_AND_RENT_COLLECTION: 'fully-managed',
            LET: 'let-only',
            RENT_COLLECTION: 'rent-collection',
          }[prop.serviceLevel],
        }),
        ...(touched &&
          (tenants.length || !prev || 'tenants' in b) && {
            tenants: tenants.map(t => ({ id: t.id, name: t.contactDetails.fullname, email: t.email })),
          }),
      },
      tenants,
      deposit: {
        type: 'TRADITIONAL',
        holder: 'Agent',
        provider: 'DPS Custodial',
        registeredDate: null,
        ...pd.deposit,
        amount: deposit,
        ...(b.depositProvider && { provider: b.depositProvider }),
        ...terms.deposit,
        ...('depositRegisteredDate' in b && {
          registeredDate: day(validDate(b.depositRegisteredDate, 'Deposit protected on')),
        }),
      },
      agentSignature: stageChanged && !signed ? undefined : pd.agentSignature,
      progress: stageChanged || !pd.progress ? progress(stage) : pd.progress,
    },
  };
}
