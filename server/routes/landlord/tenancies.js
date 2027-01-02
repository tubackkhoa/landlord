// Tenancies: what is shown, signing the contract, the offer and the reference report
import { repo } from '../../core/db.js';
import { today } from '../../core/format.js';
import { fail, tx } from '../../core/http.js';
import { notifyAgency, tenancyPage } from '../../email/notify.js';
import { sendFile } from '../../records/files.js';
import { approveReport, reportFor } from '../../references/report.js';
import { agreementOf, canSignNow, moveOn, runningIds } from '../../tenancies/lifecycle.js';
import { answerOffer, offerFor, sendOffer } from '../../tenancies/offers.js';
import { toProperty } from './properties.js';
import { captured, capturedFor, gbp, iso, mgmt, myProperties, setState, state } from './scope.js';
import { checkTypedName } from './validate.js';

export const rawTenancies = p => {
  const rows = new Map(
    repo.list('tenancies', { where: { 'property.id': String(p.id) }, limit: 1000 }).results.map(t => [t.id, t]),
  );
  for (const t of repo.getMany('tenancies', p.tenancyIds)) rows.set(t.id, t);
  return [...rows.values()].filter(t => !t.archived && !t.detail?.main?.archived);
};

function tenancyStatus(t, p) {
  const x = t.tenancy || {},
    end = (x.tenancyEndDate || x.endDate || '').slice(0, 10);
  if (x.stage !== 6) return 'openApplication';
  if (runningIds(p).includes(t.id)) return 'current';
  if ((x.startDate || '').slice(0, 10) > today()) return 'upcoming';
  if (end) return end < today() ? 'past' : 'current';
  return (p.tenancyIds || []).includes(t.id) ? 'past' : 'current'; // the agent's list of current tenancies decides
}

function toTenancy(t, p) {
  const x = t.tenancy || {},
    m = t.detail?.main || {},
    d = t.detail?.deposit,
    tenants = t.detail?.tenants || [];
  return {
    id: t.id,
    bedroom: x.room ?? null,
    startDate: iso(x.startDate),
    endDate: iso(x.tenancyEndDate || x.endDate),
    rollingEndDate: iso(m.rollingEndDate),
    monthlyRent: gbp(m.monthlyRentalAmount?.amount ?? tenants.reduce((n, k) => n + (+k.rent || 0) * 100, 0)),
    managementLevel: mgmt(x.serviceLevel || p.serviceLevel),
    type: (x.type || 'assured').toLowerCase(),
    status: tenancyStatus(t, p),
    isAssuredTenancyTransition: !!x.isAssuredTenancyTransition,
    canViewContract: x.stage === 6,
    hasReferencingReport: false,
    tenants: tenants.map(k => ({
      id: k.id,
      name: k.contactDetails?.fullname || k.name || 'Tenant',
      guarantor: k.guarantor ? { name: k.guarantor.contactDetails?.fullname || k.guarantor.name || 'Yes' } : null,
    })),
    deposit: d?.type
      ? { type: d.type, amount: gbp((d.amount || 0) * 100), provider: d.provider || null, holder: d.holder || null }
      : null,
    documents: [
      ...(agreementOf(t)
        ? [
            {
              type: 'tenancyAgreement',
              status: x.stage === 6 ? 'completed' : 'toSign',
              completedDate: null,
              fileId: agreementOf(t).fileId,
              url: `/api/landlord/files/${agreementOf(t).fileId}`,
            },
          ]
        : []),
      ...(t.detail?.offer?.sentAt
        ? [
            {
              type: 'offerNotice',
              status: t.detail.offer.answer || 'sent',
              completedDate: t.detail.offer.answeredAt || t.detail.offer.sentAt,
              fileId: t.detail.offer.fileId,
              url: `/api/landlord/offer/${t.id}/file`,
            },
          ]
        : []),
      ...(t.detail?.report?.sentAt
        ? [
            {
              type: 'referenceReport',
              status: t.detail.report.approvedAt ? 'approved' : 'sent',
              completedDate: t.detail.report.approvedAt || t.detail.report.sentAt,
              fileId: t.detail.report.fileId,
              url: `/api/landlord/report/${t.id}/file`,
            },
          ]
        : []),
    ],
  };
}

export function tenanciesOf(req, p) {
  const cap = capturedFor(req, p.id)?.tenancies || [],
    signed = state(req).signed || {};
  const raw = rawTenancies(p),
    known = new Set(raw.map(t => t.id)),
    owners = (p.landlordIds || []).map(Number);
  const signedAt = t => {
    const l = (t.tenancy.landlords || []).find((l, i) => l.signed && req.user.landlordIds.includes(owners[i]));
    return l && (l.signedAt || signed[t.id]);
  };
  return [
    ...cap.filter(t => !known.has(t.id)).map(t => (signed[t.id] ? { ...t, landlordSignedAt: signed[t.id] } : t)),
    ...raw.map(t => ({ ...toTenancy(t, p), landlordSignedAt: signedAt(t) || undefined })),
  ];
}
export const currentTenancies = (req, p) => tenanciesOf(req, p).filter(t => t.status === 'current');

// ---------- contract signing ----------
// The landlord record of this user that still has to sign, or null. A contract can be signed in final signing, once the agent has uploaded it.
export function pendingSigner(req, t, p) {
  const x = t.tenancy || {};
  if (!canSignNow(t) || x.landlordSigningContract === false || x.contractSignedByLandlord) return null;
  const owners = (p.landlordIds || []).map(Number);
  return req.user.landlordIds.find(id => owners.includes(id) && !x.landlords?.[owners.indexOf(id)]?.signed) ?? null;
}

function findTenancy(req) {
  const id = +req.params.id;
  for (const p of myProperties(req)) {
    const tenancy = tenanciesOf(req, p).find(t => t.id === id);
    if (!tenancy) continue;
    const raw = repo.get('tenancies', id);
    const signer = raw
      ? pendingSigner(req, raw, p)
      : !state(req).signed?.[id]
        ? (captured().actions?.find(a => a.tenancyId === id && req.user.landlordIds.includes(a.landlordId))
            ?.landlordId ?? null)
        : null;
    return { tenancy, raw, p, signer };
  }
  return fail(404, 'tenancy not found');
}

export function tenancyRoutes(r) {
  r.get('/tenancy/:id', (req, res) => {
    const { tenancy, raw, p, signer } = findTenancy(req);
    res.json({
      tenancy,
      property: toProperty(req, p),
      pid: p.id,
      signedAt: tenancy.landlordSignedAt || null,
      canSign: signer != null && !(raw && !agreementOf(raw)),
      waitingForAgreement: !!raw && raw.tenancy.stage === 5 && !agreementOf(raw),
    });
  });
  r.post(
    '/tenancy/:id/sign',
    tx(req => {
      const { tenancy, raw, p, signer } = findTenancy(req);
      if (signer == null)
        fail(
          409,
          tenancy.landlordSignedAt
            ? 'you have already signed this contract'
            : 'this contract is not ready for your signature',
        );
      checkTypedName(req);
      if (raw && +req.body.fileId !== agreementOf(raw)?.fileId)
        fail(409, 'your agent has changed the agreement. Reload the page to read it again');
      const signedAt = new Date().toISOString();
      if (raw) {
        // reflect the signature on the agent's tenancy
        const owners = (p.landlordIds || []).map(Number),
          was = raw.tenancy.landlords || [];
        const landlords = owners.map((id, i) => ({
          ...was[i],
          ...(!was[i]?.signed && {
            signed: req.user.landlordIds.includes(id),
            ...(req.user.landlordIds.includes(id) && { signedAt, signedName: req.user.name }),
          }),
        }));
        const offer = raw.detail?.['landlord-offer-status'];
        const detail = offer?.landlordSignatures
          ? {
              ...raw.detail,
              'landlord-offer-status': {
                ...offer,
                landlordSignatures: offer.landlordSignatures.map(s =>
                  req.user.landlordIds.includes(s.landlordId) ? { ...s, tenancyAgreementSigned: true } : s,
                ),
              },
            }
          : raw.detail;
        repo.update('tenancies', raw.id, {
          tenancy: { ...raw.tenancy, landlords, contractSignedByLandlord: landlords.every(l => l.signed) },
          detail,
        });
        moveOn(raw.id);
        if (repo.get('tenancies', raw.id).tenancy.stage === 7)
          notifyAgency(
            'Everyone has signed',
            `All parties have signed the agreement for ${raw.property.address.address1}, ${raw.property.address.postcode}. You can now execute the tenancy.`,
            tenancyPage(raw.id),
          );
      } else setState(req, { signed: { ...state(req).signed, [tenancy.id]: signedAt } });
      return { signedAt };
    }),
  );
}

export function offerAndReportRoutes(r) {
  // The offer notice and the reference report that the agent sent
  const ownTenancy = req =>
    (/^\d{1,15}$/.test(req.params.id) &&
      myProperties(req)
        .flatMap(rawTenancies)
        .find(t => t.id === +req.params.id)) ||
    fail(404, 'not found');
  r.get('/offer/:id', (req, res) => res.json(offerFor(ownTenancy(req))));
  r.get('/offer/:id/file', (req, res) => sendOffer(res, ownTenancy(req)));
  r.post(
    '/offer/:id',
    tx(req => answerOffer(ownTenancy(req), req.body, req.user)),
  );
  r.get('/report/:id', (req, res) => res.json(reportFor(ownTenancy(req))));
  r.get('/report/:id/file', (req, res) => {
    const t = ownTenancy(req);
    reportFor(t);
    sendFile(res, t.detail.report.fileId);
  });
  r.post(
    '/report/:id',
    tx(req => approveReport(ownTenancy(req), req.body, req.user)),
  );
}
