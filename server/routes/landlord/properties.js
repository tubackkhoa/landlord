// One property: overview, move out and insurance
import { branding } from '../../agency/branding.js';
import { repo } from '../../core/db.js';
import { today } from '../../core/format.js';
import { fail, tx } from '../../core/http.js';
import { validDate } from '../../core/validate.js';
import { notifyAgency } from '../../email/notify.js';
import { create } from '../../records/index.js';
import { isActivePolicy } from '../../tenancies/lifecycle.js';
import { CERTS, safetyDoc } from './certificates.js';
import { captured, capturedFor, landlordIdFor, mgmt, myProperty, setState, state, toAddress } from './scope.js';
import { currentTenancies, tenanciesOf } from './tenancies.js';
import { myTerms } from './terms.js';
import { futureDate, text } from './validate.js';

export const company = l => {
  const c = captured().companies?.find(c => c.id === (l?.company?.id ?? l?.companyId)) || captured().companies?.[0];
  const look = branding();
  return {
    id: c?.id ?? l?.companyId ?? 0,
    name: c?.name ?? repo.kvGet('company')?.name ?? l?.company?.name ?? '',
    logoUrl: look.ownLogo ? look.logo : (c?.logoUrl ?? look.logo),
  };
};

export function toProperty(req, p) {
  const cap = capturedFor(req, p.id)?.property,
    landlordId = landlordIdFor(req, p),
    a = toAddress(p.address);
  return {
    ...cap,
    id: p.id,
    landlordId,
    company: company(repo.get('landlords', landlordId)),
    address: { ...cap?.address, ...a, country: a.country ?? cap?.address?.country ?? null },
    occupancyStatus: currentTenancies(req, p).length ? 'occupied' : 'vacant',
    managementLevel: mgmt(p.serviceLevel),
    isHmo: !!p.detail?.isHmo,
    bedrooms: p.detail?.bedrooms > 0 ? p.detail.bedrooms : null,
    isArchived: false,
  };
}

const IN_PROGRESS = ['created', 'sent', 'supplier-identified'];
const movesOf = p =>
  repo
    .all('moves')
    .filter(m => +m.propertyId === p.id)
    .sort((a, b) => String(b.moveDate).localeCompare(String(a.moveDate)))
    .map(m => ({
      id: m.id,
      type: m.type,
      date: m.moveDate,
      status: (m.utilityMoves || []).some(u => IN_PROGRESS.includes(u.status)) ? 'inProgress' : 'completed',
      utilities: (m.utilityMoves || []).map(u => ({
        type: u.type,
        supplier: u.supplier?.name || null,
        status: u.status,
      })),
    }));

// A landlord who manages the property themselves (let only, not an HMO) tells the agent about a move out, once per tenancy
function canMoveOut(req, p) {
  if (mgmt(p.serviceLevel) !== 'letOnly' || p.detail?.isHmo) return [];
  const outs = repo.all('moves').filter(m => +m.propertyId === p.id && m.type === 'move-out'),
    busy = m => m.moveDate >= today() || (m.utilityMoves || []).some(u => IN_PROGRESS.includes(u.status));
  return currentTenancies(req, p)
    .filter(t => repo.get('tenancies', t.id) && !outs.some(m => (m.tenancyId ? +m.tenancyId === t.id : busy(m))))
    .map(t => ({ id: t.id, startDate: t.startDate, bedroom: t.bedroom, tenants: t.tenants.map(x => x.name) }));
}

function rentProtection(p) {
  const pol = repo
    .list('policies', { where: { propertyId: String(p.id) }, limit: 1000 })
    .results.filter(x => x.policyStatus !== 'cancelled')
    .sort((a, b) => String(b.coverEndDate).localeCompare(String(a.coverEndDate)))[0];
  const active = !!pol && isActivePolicy(pol);
  return {
    agencyRentProtectionEnabled: true,
    coverage: [
      {
        bedroom: null,
        hasOpenLandlordRequest: false,
        status: active ? 'covered' : 'noPolicies',
        mostRecentPolicy: pol
          ? { startDate: pol.coverStartDate, endDate: pol.coverEndDate, status: pol.policyStatus }
          : null,
      },
    ],
  };
}

export function propertyRoutes(r) {
  r.get('/property/:id', (req, res) => {
    const p = myProperty(req),
      cap = capturedFor(req, p.id),
      own = state(req).property?.[p.id] || {};
    const llbc = 'llbc' in own ? (own.llbc ? [own.llbc] : []) : cap?.llbc || [];
    res.json({
      property: toProperty(req, p),
      rentProtection: rentProtection(p),
      llbc,
      insurance:
        'llbc' in own
          ? [{ type: 'buildingsAndContentsInsurance', expiryDate: own.llbc?.expiryDate ?? null }]
          : cap?.insurance || [{ type: 'buildingsAndContentsInsurance', expiryDate: null }],
      safety: Object.keys(CERTS).map(t => safetyDoc(req, p, t)),
      moves: { propertyMoves: movesOf(p), canMoveOut: canMoveOut(req, p) },
      tenancies: tenanciesOf(req, p),
      termsOfBusiness: [...myTerms(req).filter(x => x.propertyId === p.id), ...(cap?.termsOfBusiness || [])],
    });
  });

  r.post(
    '/property/:id/move-out',
    tx(req => {
      const p = myProperty(req),
        b = req.body || {},
        t =
          canMoveOut(req, p).find(t => t.id === b.tenancyId) ||
          fail(409, 'You cannot add a move out for this tenancy. Please contact your agent');
      const moveDate = (validDate(b.moveDate, 'Move out date') || fail(400, 'Move out date is required')).slice(0, 10),
        latest = new Date(Date.now() + 366 * 864e5).toISOString().slice(0, 10);
      if (moveDate < (t.startDate || '').slice(0, 10))
        fail(400, 'The move out date is before the start of the tenancy');
      if (moveDate > latest) fail(400, 'The move out date is more than a year away');
      if (!['agent', 'landlord'].includes(b.suppliers)) fail(400, 'Say who tells the suppliers');
      create(
        'moves',
        { type: 'move-out', propertyId: p.id, tenancyId: t.id, moveDate, suppliersToldBy: b.suppliers },
        { user: req.user },
      );
      notifyAgency(
        'A landlord added a move out',
        `${req.user.name} says the tenants of ${p.address.address1}, ${p.address.postcode} move out on ${moveDate.split('-').reverse().join('/')}. ${b.suppliers === 'agent' ? 'They would like you to tell the council and the suppliers.' : 'They will tell the council and the suppliers themselves.'}`,
        `/company/main/agent_manage_property/${p.id}/utilities`,
      );
      return { ok: true };
    }),
  );
}

export function insuranceRoutes(r) {
  const saveInsurance = (req, p, llbc) => {
    const all = state(req).property || {};
    setState(req, { property: { ...all, [p.id]: { ...all[p.id], llbc } } });
  };
  r.put('/property/:id/insurance', (req, res) => {
    const p = myProperty(req),
      b = req.body || {};
    if (typeof b.insuranceInPlace !== 'boolean') fail(400, 'say whether insurance is in place');
    const llbc = {
      propertyId: p.id,
      insuranceInPlace: b.insuranceInPlace,
      expiryDate: b.insuranceInPlace && b.expiryDate ? futureDate(b.expiryDate, 'expiry date') : null,
      noPolicyReason: b.insuranceInPlace ? null : text(b.noPolicyReason, 'reason', { max: 500 }) || null,
    };
    saveInsurance(req, p, llbc);
    res.json(llbc);
  });
  r.delete('/property/:id/insurance', (req, res) => {
    saveInsurance(req, myProperty(req), null);
    res.json({ ok: true });
  });
}
