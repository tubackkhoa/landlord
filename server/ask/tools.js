// What Ask SmartProp can look up, and what it may see of each record
import { AML_STATUS, CLAIM_STATUS, FREQUENCY, TYPES } from '../../shared/tenancy.js';
import { repo } from '../core/db.js';
import { today } from '../core/format.js';
import { fail } from '../core/http.js';
import { filterOf } from '../records/filters.js';
import { VIEWS } from '../records/routes.js';
import { currentTenancyIds, isEndingSoon, withOccupancy, withPolicyStatus } from '../tenancies/lifecycle.js';
import { rentMonth } from '../tenancies/rent.js';

const STAGE = {
  1: 'draft',
  2: 'sign up',
  3: 'referencing',
  4: 'referencing',
  5: 'final signing',
  7: 'all signed',
  6: 'complete',
};
const day = v => (v || '').slice(0, 10) || null,
  ref = (kind, id) => (id ? `[[${kind}:${id}]]` : null);

// What the model may see of each record. Nothing that a person typed freely and nothing that identifies someone
const SEEN = {
  tenancies: [
    'tenancy',
    t => ({
      property: ref('property', t.property.id),
      type: TYPES[t.tenancy.type] || t.tenancy.type,
      status: STAGE[t.tenancy.stage],
      startDate: day(t.tenancy.startDate),
      contractEndDate: day(t.tenancy.endDate),
      tenancyEndDate: day(t.tenancy.tenancyEndDate),
      renewal: !!t.tenancy.isRenewal,
      tenants: (t.detail?.tenants || t.tenancy.tenants || []).length,
      monthlyRent: (t.detail?.main?.monthlyRentalAmount?.amount ?? 0) / 100,
      rentPaid: FREQUENCY[t.detail?.main?.rentDetails?.paymentFrequency] || null,
      deposit: t.detail?.deposit?.amount ?? null,
      depositScheme: t.detail?.deposit?.provider || null,
      depositProtectedOn: day(t.detail?.deposit?.registeredDate),
    }),
  ],
  properties: [
    'property',
    p => ({
      serviceLevel: p.serviceLevel,
      status: p.archived ? 'archived' : withOccupancy(p).currentTenancies.length ? 'occupied' : 'vacant',
      country: p.address.country,
      bedrooms: p.detail?.bedrooms > 0 ? p.detail.bedrooms : null,
      hmo: !!p.detail?.isHmo,
      licence: p.licence?.status || 'not checked',
      licenceExpires: day(p.licence?.expiresAt),
      registrationNumberSet: !!p.detail?.propertyRegistrationNumber,
      landlords: (p.landlordIds || []).map(id => ref('landlord', id)),
      tenancies: (p.tenancyIds || []).map(id => ref('tenancy', id)),
    }),
  ],
  landlords: [
    'landlord',
    l => ({
      isCompany: !!l.companyName,
      moneyLaunderingCheck: AML_STATUS[l.aml?.amlCheck?.status] || 'not requested',
      checkCompleted: day(l.aml?.amlCheck?.completedAt),
      agentSignsForThem: !!l.detail?.signForLandlord,
      properties: (l.propertyIds || []).map(id => ref('property', id)),
    }),
  ],
  certificates: [
    null,
    c => ({
      property: ref('property', c.propertyId),
      certificate: c.certificateType,
      expires: day(c.certificateExpiresAt),
    }),
  ],
  applications: [
    'application',
    a => ({
      property: ref('property', a.propertyId),
      sent: day(a.dateFormSent),
      formFilledIn: !!a.applicationIsComplete,
      status: a.status,
    }),
  ],
  claims: [
    null,
    c => ({
      property: ref('property', c.propertyId),
      date: c.date,
      status: c.status,
      rentSchedule: c.rentSchedule,
      owed: c.amount,
      paid: c.paid || 0,
    }),
  ],
  policies: [
    null,
    x => {
      const p = withPolicyStatus(x);
      return {
        property: ref('property', p.propertyId),
        status: p.policyStatus,
        from: day(p.coverStartDate),
        until: day(p.coverEndDate),
        renewal: p.renewalStatus,
      };
    },
  ],
  terms: [
    null,
    x => ({
      property: ref('property', x.propertyId),
      landlord: ref('landlord', x.landlordId),
      status: x.status === 'signed' ? 'signed' : 'waiting for the landlord',
      added: day(x.createdAt),
      signed: day(x.signedAt),
    }),
  ],
  moves: [
    null,
    m => ({
      property: ref('property', m.propertyId),
      type: m.type,
      date: m.moveDate,
      utilities: (m.utilityMoves || []).map(u => `${u.type}: ${u.status}`),
    }),
  ],
};
export const KIND = {
  tenancy: 'tenancies',
  property: 'properties',
  landlord: 'landlords',
  application: 'applications',
};
const show = (r, x) => {
  const [kind, see] = SEEN[r];
  return { ...(kind && { ref: ref(kind, x.id) }), ...see(x) };
};

const text = { type: 'string' };
export const TOOLS = [
  [
    'find_records',
    "Search or count this agency's records. `total` is the full count, `records` only the first ones.",
    {
      type: { type: 'string', enum: Object.keys(SEEN) },
      search: { ...text, description: 'Words from a name, email or address, exactly as the agent typed them' },
      view: {
        type: 'string',
        enum: ['open', 'current', 'ending'],
        description: 'Tenancies only: open = not complete, current = running today, ending = ends within 60 days',
      },
      filters: {
        type: 'object',
        additionalProperties: text,
        description: `Several values are separated by commas, dates are YYYY-MM-DD. tenancies: startFrom, startTo, endFrom, endTo, tenancyEndFrom, tenancyEndTo, type (${Object.keys(TYPES)}), completed (yes/no), renewal (yes/no), archived (yes/no). properties: status (occupied, vacant, archived), serviceLevel (MANAGED_AND_RENT_COLLECTION, LET, RENT_COLLECTION), country. landlords: aml (not-requested, not-available, ${Object.keys(AML_STATUS)}). certificates: status (expired, expiring, missing, valid), kind (eicr-certificate, epc-certificate, gas-certificate). claims: status (${CLAIM_STATUS}), dateFrom, dateTo. applications: status (active, archived), completed (yes/no). policies: status (requested, approved, expired, cancelled). terms: status (sent, signed). moves: type (move-in, move-out), dateFrom, dateTo.`,
      },
      limit: { type: 'integer', description: 'At most 25' },
    },
    ['type'],
  ],
  ['get_record', 'One record by its reference, for example tenancy:12', { ref: text }, ['ref']],
  [
    'rent_month',
    'Rent due and received in one month, and who has not paid',
    { month: { ...text, description: 'YYYY-MM' } },
    ['month'],
  ],
  ['overview', 'Counts for the whole agency today', {}, []],
].map(([name, description, properties, required]) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
}));

const RUN = {
  find_records({ type, search, view, filters, limit }) {
    if (!Object.hasOwn(SEEN, type)) fail(400, 'Unknown type');
    if (view && !(type === 'tenancies' && Object.hasOwn(VIEWS.tenancies, view))) fail(400, 'Unknown view');
    const inView = view && VIEWS.tenancies[view](),
      chosen = filterOf(type, Object.fromEntries(Object.entries(filters || {}).map(([k, v]) => [k, String(v)])));
    const { total, results } = repo.list(type, {
      q: String(search || '').slice(0, 200),
      limit: Math.min(25, Math.max(1, +limit || 10)),
      sort: type === 'tenancies' ? '-tenancy.startDate' : undefined,
      filter: inView && chosen ? x => inView(x) && chosen(x) : inView || chosen || undefined,
    });
    return { total, records: results.map(x => show(type, x)) };
  },
  get_record({ ref: r }) {
    const [, kind, id] = /^\[?\[?(\w+):(\d+)\]?\]?$/.exec(String(r)) || [];
    const row = Object.hasOwn(KIND, kind || '') && repo.get(KIND[kind], id);
    return row ? show(KIND[kind], row) : fail(404, 'There is no such record');
  },
  rent_month({ month }) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) fail(400, 'Month must be YYYY-MM');
    const m = rentMonth(month),
      notPaid = m.rows.filter(x => x.status !== 'paid');
    return {
      month,
      due: m.total,
      received: m.received,
      tenancies: m.rows.length,
      notFullyPaidCount: notPaid.length,
      notFullyPaid: notPaid
        .slice(0, 40)
        .map(x => ({ tenancy: ref('tenancy', x.id), rent: x.rent, paid: x.paid, due: x.due, late: x.due < today() })),
    };
  },
  overview() {
    const ts = repo.all('tenancies'),
      n = f => ts.filter(f).length;
    return {
      landlords: repo.count('landlords'),
      properties: repo.count('properties'),
      tenancies: ts.length,
      currentTenancies: currentTenancyIds().size,
      endingWithin60Days: n(isEndingSoon),
      openByStatus: Object.fromEntries(
        [1, 2, 3, 5, 7].map(s => [STAGE[s], n(t => t.tenancy.stage === s || (s === 3 && t.tenancy.stage === 4))]),
      ),
      unsignedTermsOfBusiness: repo.all('terms').filter(x => x.status !== 'signed').length,
    };
  },
};

export function run(call) {
  try {
    const f = Object.hasOwn(RUN, call.function?.name) ? RUN[call.function.name] : fail(400, 'Unknown tool');
    return f(JSON.parse(call.function.arguments || '{}') || {});
  } catch (e) {
    return { error: e.status ? e.message : 'That could not be looked up' };
  }
}
