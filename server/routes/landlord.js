// Landlord hub API. Everything is scoped to req.user.landlordIds; records of other landlords answer 404.
// Data: the landlord hub responses captured from the live site (kv 'landlord') for properties they cover, otherwise the
// same shapes built from the agent's resources (which win: they are up to date). A landlord's own answers live in kv 'landlord_state:<landlord id>'.
import { branding } from '../branding.js';
import { Router } from 'express';
import { repo } from '../db.js';
import { notifyAgency, tenancyPage } from '../notify.js';
import { addDocument, create, removeDocument, validDate, sendFile, tx } from '../crud.js';
import { answerOffer, offerFor, offerWaits, sendOffer } from '../offers.js';
import { approveReport, reportFor, reportWaits } from '../references.js';
import { agreementOf, canSignNow, isActivePolicy, moveOn, runningIds } from '../lifecycle.js';

const r = Router();
const captured = () => repo.kvGet('landlord') || {};
const stateKey = req => 'landlord_state:' + req.user.id;
const state = req => repo.kvGet(stateKey(req)) || {};
const setState = (req, patch) => repo.kvSet(stateKey(req), { ...state(req), ...patch });

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const today = () => new Date().toISOString().slice(0, 10);
const iso = d => (d ? String(d).slice(0, 10) + 'T00:00:00+00:00' : null);
const gbp = amount => ({ currency: 'GBP', amount: Math.round(amount || 0) });
const text = (v, label, { max = 200, required = false } = {}) => {
  if (v != null && typeof v !== 'string') fail(400, `${label} must be text`);
  const s = (v || '').trim();
  if (required && !s) fail(400, `${label} is required`);
  if (s.length > max) fail(400, `${label} is too long`);
  return s;
};
const futureDate = (v, label) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) fail(400, `${label} is not a valid date`);
  if (v < today()) fail(400, `${label} is in the past`);
  return v;
};
// fail() inside a handler: Express answers { error } with that status
const mgmt = s => (/managed/i.test(s || '') ? 'fullyManaged' : /rent.?collection/i.test(s || '') ? 'rentCollection' : 'letOnly');
const toAddress = (a = {}) => ({ line1: a.address1 ?? a.line1 ?? '', line2: a.address2 ?? a.line2 ?? '', line3: a.city ?? a.line3 ?? '', postcode: a.postcode ?? '', country: a.country ?? null });

// ---------- lookups (always through the signed-in landlord's ids) ----------
const myLandlords = req => repo.getMany('landlords', req.user.landlordIds);
function myProperties(req) {
  const linked = new Set(myLandlords(req).flatMap(l => l.propertyIds || []));
  return repo.all('properties').filter(p => !p.archived && ((p.landlordIds || []).some(id => req.user.landlordIds.includes(+id)) || linked.has(p.id)));
}
const landlordIdFor = (req, p) => req.user.landlordIds.find(id => (p.landlordIds || []).map(Number).includes(id))
  ?? myLandlords(req).find(l => (l.propertyIds || []).includes(p.id))?.id;
const myProperty = req => myProperties(req).find(p => p.id === +req.params.id) || fail(404, 'property not found');
const capturedFor = (req, id) => { const c = captured(); return c.properties?.some(p => p.id === id && req.user.landlordIds.includes(p.landlordId)) ? c.property?.[id] : null; };

const rawTenancies = p => {
  const rows = new Map(repo.list('tenancies', { where: { 'property.id': String(p.id) }, limit: 1000 }).results.map(t => [t.id, t]));
  for (const t of repo.getMany('tenancies', p.tenancyIds)) rows.set(t.id, t);
  return [...rows.values()].filter(t => !t.archived && !t.detail?.main?.archived);
};
function tenancyStatus(t, p) {
  const x = t.tenancy || {}, end = (x.tenancyEndDate || x.endDate || '').slice(0, 10);
  if (x.stage !== 6) return 'openApplication';
  if (runningIds(p).includes(t.id)) return 'current';
  if ((x.startDate || '').slice(0, 10) > today()) return 'upcoming';
  if (end) return end < today() ? 'past' : 'current';
  return (p.tenancyIds || []).includes(t.id) ? 'past' : 'current'; // the agent's list of current tenancies decides
}
function toTenancy(t, p) {
  const x = t.tenancy || {}, m = t.detail?.main || {}, d = t.detail?.deposit, tenants = t.detail?.tenants || [];
  return {
    id: t.id, bedroom: x.room ?? null, startDate: iso(x.startDate), endDate: iso(x.tenancyEndDate || x.endDate), rollingEndDate: iso(m.rollingEndDate),
    monthlyRent: gbp(m.monthlyRentalAmount?.amount ?? tenants.reduce((n, k) => n + (+k.rent || 0) * 100, 0)),
    managementLevel: mgmt(x.serviceLevel || p.serviceLevel), type: (x.type || 'assured').toLowerCase(), status: tenancyStatus(t, p),
    isAssuredTenancyTransition: !!x.isAssuredTenancyTransition, canViewContract: x.stage === 6, hasReferencingReport: false,
    tenants: tenants.map(k => ({ id: k.id, name: k.contactDetails?.fullname || k.name || 'Tenant', guarantor: k.guarantor ? { name: k.guarantor.contactDetails?.fullname || k.guarantor.name || 'Yes' } : null })),
    deposit: d?.type ? { type: d.type, amount: gbp((d.amount || 0) * 100), provider: d.provider || null, holder: d.holder || null } : null,
    documents: [...(agreementOf(t) ? [{ type: 'tenancyAgreement', status: x.stage === 6 ? 'completed' : 'toSign', completedDate: null, fileId: agreementOf(t).fileId, url: `/api/landlord/files/${agreementOf(t).fileId}` }] : []),
      ...(t.detail?.offer?.sentAt ? [{ type: 'offerNotice', status: t.detail.offer.answer || 'sent', completedDate: t.detail.offer.answeredAt || t.detail.offer.sentAt, fileId: t.detail.offer.fileId, url: `/api/landlord/offer/${t.id}/file` }] : []),
      ...(t.detail?.report?.sentAt ? [{ type: 'referenceReport', status: t.detail.report.approvedAt ? 'approved' : 'sent', completedDate: t.detail.report.approvedAt || t.detail.report.sentAt, fileId: t.detail.report.fileId, url: `/api/landlord/report/${t.id}/file` }] : [])],
  };
}
function tenanciesOf(req, p) {
  const cap = capturedFor(req, p.id)?.tenancies || [], signed = state(req).signed || {};
  const raw = rawTenancies(p), known = new Set(raw.map(t => t.id)), owners = (p.landlordIds || []).map(Number);
  const signedAt = t => { const l = (t.tenancy.landlords || []).find((l, i) => l.signed && req.user.landlordIds.includes(owners[i])); return l && (l.signedAt || signed[t.id]); };
  return [...cap.filter(t => !known.has(t.id)).map(t => (signed[t.id] ? { ...t, landlordSignedAt: signed[t.id] } : t)), ...raw.map(t => ({ ...toTenancy(t, p), landlordSignedAt: signedAt(t) || undefined }))];
}
const currentTenancies = (req, p) => tenanciesOf(req, p).filter(t => t.status === 'current');

const company = l => {
  const c = captured().companies?.find(c => c.id === (l?.company?.id ?? l?.companyId)) || captured().companies?.[0];
  const look = branding();
  return { id: c?.id ?? l?.companyId ?? 0, name: c?.name ?? repo.kvGet('company')?.name ?? l?.company?.name ?? '', logoUrl: look.ownLogo ? look.logo : c?.logoUrl ?? look.logo };
};
function toProperty(req, p) {
  const cap = capturedFor(req, p.id)?.property, landlordId = landlordIdFor(req, p), a = toAddress(p.address);
  return {
    ...cap, id: p.id, landlordId, company: company(repo.get('landlords', landlordId)),
    address: { ...cap?.address, ...a, country: a.country ?? cap?.address?.country ?? null },
    occupancyStatus: currentTenancies(req, p).length ? 'occupied' : 'vacant', managementLevel: mgmt(p.serviceLevel),
    isHmo: !!p.detail?.isHmo, bedrooms: p.detail?.bedrooms > 0 ? p.detail.bedrooms : null, isArchived: false,
  };
}

// ---------- certificates (stored in the agent's certificates resource) ----------
const CERTS = { epc: 'epc-certificate', gasSafety: 'gas-certificate', eicr: 'eicr-certificate' };
const certRows = (p, type) => repo.list('certificates', { where: { propertyId: String(p.id) }, limit: 1000 }).results.filter(c => c.certificateType === CERTS[type]);
// The uploaded file behind a certificate. Imported documents only have a link to the old system, so they can't be opened
const storedFile = (p, type, expiresAt) => (p.detail?.files || []).findLast(f => f.fileType === CERTS[type] && String(f.fileUrl).startsWith('/api/files/') && (f.expiresAt || '').slice(0, 10) === expiresAt.slice(0, 10));
const isMine = (req, c) => !!c.landlordUpload && req.user.landlordIds.includes(c.landlordUpload.landlordId);
function safetyDoc(req, p, type) {
  const c = certRows(p, type).filter(c => c.certificateExpiresAt).sort((a, b) => b.certificateExpiresAt.localeCompare(a.certificateExpiresAt))[0];
  if (!c) return { type, expiresAt: null, hasDocument: false, status: 'missing', addedAt: null, canEdit: false, canUpload: true };
  const cap = capturedFor(req, p.id)?.safety?.find(s => s.type === type), expired = c.certificateExpiresAt.slice(0, 10) < today(), mine = isMine(req, c), file = storedFile(p, type, c.certificateExpiresAt);
  return { type, fileUrl: file ? `/api/landlord/files/${file.fileId}` : null, expiresAt: iso(c.certificateExpiresAt), hasDocument: true, status: expired ? 'expired' : 'uploaded', addedAt: c.landlordUpload?.addedAt ?? cap?.addedAt ?? null, fileName: mine ? c.landlordUpload.fileName : null, canEdit: mine, canUpload: expired };
}
const certType = req => (Object.hasOwn(CERTS, req.params.type) ? req.params.type : fail(400, 'unknown certificate type'));

const IN_PROGRESS = ['created', 'sent', 'supplier-identified'];
const movesOf = p => repo.all('moves').filter(m => +m.propertyId === p.id)
  .sort((a, b) => String(b.moveDate).localeCompare(String(a.moveDate)))
  .map(m => ({ id: m.id, type: m.type, date: m.moveDate, status: (m.utilityMoves || []).some(u => IN_PROGRESS.includes(u.status)) ? 'inProgress' : 'completed', utilities: (m.utilityMoves || []).map(u => ({ type: u.type, supplier: u.supplier?.name || null, status: u.status })) }));
// A landlord who manages the property themselves (let only, not an HMO) tells the agent about a move out, once per tenancy
function canMoveOut(req, p) {
  if (mgmt(p.serviceLevel) !== 'letOnly' || p.detail?.isHmo) return [];
  const outs = repo.all('moves').filter(m => +m.propertyId === p.id && m.type === 'move-out'), busy = m => m.moveDate >= today() || (m.utilityMoves || []).some(u => IN_PROGRESS.includes(u.status));
  return currentTenancies(req, p).filter(t => repo.get('tenancies', t.id) && !outs.some(m => (m.tenancyId ? +m.tenancyId === t.id : busy(m)))).map(t => ({ id: t.id, startDate: t.startDate, bedroom: t.bedroom, tenants: t.tenants.map(x => x.name) }));
}
function rentProtection(p) {
  const pol = repo.list('policies', { where: { propertyId: String(p.id) }, limit: 1000 }).results.filter(x => x.policyStatus !== 'cancelled').sort((a, b) => String(b.coverEndDate).localeCompare(String(a.coverEndDate)))[0];
  const active = !!pol && isActivePolicy(pol);
  return { agencyRentProtectionEnabled: true, coverage: [{ bedroom: null, hasOpenLandlordRequest: false, status: active ? 'covered' : 'noPolicies', mostRecentPolicy: pol ? { startDate: pol.coverStartDate, endDate: pol.coverEndDate, status: pol.policyStatus } : null }] };
}

// ---------- contract signing ----------
// The landlord record of this user that still has to sign, or null. A contract can be signed in final signing, once the agent has uploaded it.
function pendingSigner(req, t, p) {
  const x = t.tenancy || {};
  if (!canSignNow(t) || x.landlordSigningContract === false || x.contractSignedByLandlord) return null;
  const owners = (p.landlordIds || []).map(Number);
  return req.user.landlordIds.find(id => owners.includes(id) && !(x.landlords?.[owners.indexOf(id)]?.signed)) ?? null;
}
function findTenancy(req) {
  const id = +req.params.id;
  for (const p of myProperties(req)) {
    const tenancy = tenanciesOf(req, p).find(t => t.id === id);
    if (!tenancy) continue;
    const raw = repo.get('tenancies', id);
    const signer = raw ? pendingSigner(req, raw, p)
      : !state(req).signed?.[id] ? captured().actions?.find(a => a.tenancyId === id && req.user.landlordIds.includes(a.landlordId))?.landlordId ?? null : null;
    return { tenancy, raw, p, signer };
  }
  return fail(404, 'tenancy not found');
}
const myTerms = req => repo.all('terms').filter(x => req.user.landlordIds.includes(x.landlordId));
function actionsOf(req, props) {
  const signed = state(req).signed || {}, ids = new Set(props.map(p => p.id));
  const cap = (captured().actions || []).filter(a => req.user.landlordIds.includes(a.landlordId) && ids.has(a.property.id) && !signed[a.tenancyId] && !repo.get('tenancies', a.tenancyId));
  const live = props.flatMap(p => rawTenancies(p).map(t => [t, pendingSigner(req, t, p)]).filter(([, s]) => s).map(([t, landlordId]) => (
    { type: 'signTenancyAgreement', createdAt: null, tenancyId: t.id, landlordId, companyId: company(repo.get('landlords', landlordId)).id, property: { id: p.id, address: toAddress(p.address) } })));
  const notices = props.flatMap(p => rawTenancies(p).flatMap(t => [offerWaits(t) && ['answerOffer', t.detail.offer.sentAt], reportWaits(t) && ['approveReport', t.detail.report.sentAt]].filter(Boolean).map(([type, createdAt]) => ({ type, createdAt, tenancyId: t.id, landlordId: (p.landlordIds || []).find(id => req.user.landlordIds.includes(id)), companyId: company(repo.get('landlords', (p.landlordIds || []).find(id => req.user.landlordIds.includes(id)))).id, property: { id: p.id, address: toAddress(p.address) } }))));
  const terms = myTerms(req).filter(x => x.status === 'sent' && ids.has(x.propertyId)).map(x => ({ type: 'signTermsOfBusiness', createdAt: x.createdAt, termsId: x.id, landlordId: x.landlordId, companyId: company(repo.get('landlords', x.landlordId)).id, property: { id: x.propertyId, address: toAddress(repo.get('properties', x.propertyId).address) } }));
  return [...cap, ...notices, ...terms, ...live];
}

// ---------- routes ----------
r.get('/home', (req, res) => {
  const c = captured(), { q = '', company: co = '', hmo = '' } = req.query, all = myProperties(req);
  const words = String(q).trim().toLowerCase(), companies = co ? String(co).split(',').map(Number) : null, types = hmo ? String(hmo).split(',') : null;
  const everything = all.map(p => ({ ...toProperty(req, p), monthlyRent: gbp(currentTenancies(req, p).reduce((n, t) => n + t.monthlyRent.amount, 0)) }));
  const properties = everything.filter(p => (!words || [p.address.line1, p.address.line2, p.address.line3, p.address.postcode].filter(Boolean).join(' ').toLowerCase().includes(words.replace(/,/g, '')) || [p.address.line1, p.address.line2, p.address.line3, p.address.postcode].filter(Boolean).join(', ').toLowerCase().includes(words))
    && (!companies || companies.includes(p.company.id)) && (!types || types.includes(p.isHmo ? 'hmo' : 'nonHmo')));
  const list = [...new Map((everything.length ? everything.map(p => p.company) : myLandlords(req).map(company)).map(x => [x.id, x])).values()];
  res.json({
    companies: list, properties, actions: actionsOf(req, all),
    summary: list.map(x => ({ companyId: x.id, propertyCount: everything.filter(p => p.company.id === x.id).length, landlordIdentityCheck: myLandlords(req).find(l => l.amlCheck)?.amlCheck ?? null })),
    settings: c.settings || {},
  });
});

r.get('/property/:id', (req, res) => {
  const p = myProperty(req), cap = capturedFor(req, p.id), own = state(req).property?.[p.id] || {};
  const llbc = 'llbc' in own ? (own.llbc ? [own.llbc] : []) : cap?.llbc || [];
  res.json({
    property: toProperty(req, p), rentProtection: rentProtection(p), llbc,
    insurance: 'llbc' in own ? [{ type: 'buildingsAndContentsInsurance', expiryDate: own.llbc?.expiryDate ?? null }] : cap?.insurance || [{ type: 'buildingsAndContentsInsurance', expiryDate: null }],
    safety: Object.keys(CERTS).map(t => safetyDoc(req, p, t)), moves: { propertyMoves: movesOf(p), canMoveOut: canMoveOut(req, p) },
    tenancies: tenanciesOf(req, p), termsOfBusiness: [...myTerms(req).filter(x => x.propertyId === p.id), ...(cap?.termsOfBusiness || [])],
  });
});

r.post('/property/:id/move-out', tx(req => {
  const p = myProperty(req), b = req.body || {}, t = canMoveOut(req, p).find(t => t.id === b.tenancyId) || fail(409, 'You cannot add a move out for this tenancy. Please contact your agent');
  const moveDate = (validDate(b.moveDate, 'Move out date') || fail(400, 'Move out date is required')).slice(0, 10), latest = new Date(Date.now() + 366 * 864e5).toISOString().slice(0, 10);
  if (moveDate < (t.startDate || '').slice(0, 10)) fail(400, 'The move out date is before the start of the tenancy'); if (moveDate > latest) fail(400, 'The move out date is more than a year away');
  if (!['agent', 'landlord'].includes(b.suppliers)) fail(400, 'Say who tells the suppliers');
  create('moves', { type: 'move-out', propertyId: p.id, tenancyId: t.id, moveDate, suppliersToldBy: b.suppliers }, { user: req.user });
  notifyAgency('A landlord added a move out', `${req.user.name} says the tenants of ${p.address.address1}, ${p.address.postcode} move out on ${moveDate.split('-').reverse().join('/')}. ${b.suppliers === 'agent' ? 'They would like you to tell the council and the suppliers.' : 'They will tell the council and the suppliers themselves.'}`, `/company/main/agent_manage_property/${p.id}/utilities`);
  return { ok: true };
}));

const saveInsurance = (req, p, llbc) => { const all = state(req).property || {}; setState(req, { property: { ...all, [p.id]: { ...all[p.id], llbc } } }); };
r.put('/property/:id/insurance', (req, res) => {
  const p = myProperty(req), b = req.body || {};
  if (typeof b.insuranceInPlace !== 'boolean') fail(400, 'say whether insurance is in place');
  const llbc = { propertyId: p.id, insuranceInPlace: b.insuranceInPlace, expiryDate: b.insuranceInPlace && b.expiryDate ? futureDate(b.expiryDate, 'expiry date') : null, noPolicyReason: b.insuranceInPlace ? null : text(b.noPolicyReason, 'reason', { max: 500 }) || null };
  saveInsurance(req, p, llbc);
  res.json(llbc);
});
r.delete('/property/:id/insurance', (req, res) => { saveInsurance(req, myProperty(req), null); res.json({ ok: true }); });

// Certificates are stored with the property's documents, where the agent finds them. Agent-supplied ones are read-only here.
const certRow = (p, type) => certRows(repo.get('properties', p.id), type)[0]; // the one that addDocument and removeDocument keep up to date
r.post('/property/:id/safety/:type', tx(req => {
  const p = myProperty(req), type = certType(req), b = req.body || {};
  const expiresAt = futureDate(b.expiresAt, 'expiry date'), fileName = text(b.fileName, 'file name', { required: true });
  if (typeof b.data !== 'string' || !b.data) fail(400, 'choose the certificate file');
  const rows = certRows(p, type), mine = rows.find(c => isMine(req, c));
  if (!mine && rows.some(c => c.certificateExpiresAt && c.certificateExpiresAt.slice(0, 10) >= today())) fail(409, 'a valid certificate is already on file');
  const before = mine ? mine.landlordUpload.before ?? null : certRow(p, type)?.certificateExpiresAt ?? null; // comes back when the landlord removes theirs
  if (mine?.landlordUpload.fileId) removeDocument(p.id, mine.landlordUpload.fileId);
  const file = addDocument(p.id, { fileType: CERTS[type], fileName, data: b.data, expiresAt, documentName: 'Uploaded by the landlord' });
  repo.update('certificates', certRow(p, type).id, { landlordUpload: { landlordId: landlordIdFor(req, p), fileName: file.fileName, fileId: file.fileId, addedAt: new Date().toISOString(), before } });
  return safetyDoc(req, myProperty(req), type);
}));
r.delete('/property/:id/safety/:type', tx(req => {
  const p = myProperty(req), type = certType(req), rows = certRows(p, type), mine = rows.find(c => isMine(req, c));
  if (!mine) { if (rows.some(c => c.certificateExpiresAt)) fail(403, 'this certificate was added by your agent'); fail(404, 'no certificate on file'); }
  if (mine.landlordUpload.fileId && p.detail?.files?.some(f => f.fileId === mine.landlordUpload.fileId)) removeDocument(p.id, mine.landlordUpload.fileId);
  repo.update('certificates', mine.id, { certificateExpiresAt: mine.landlordUpload.before ?? null, landlordUpload: null });
  return safetyDoc(req, myProperty(req), type);
}));
// Files a landlord may open: certificates of their properties, and the agreements of the tenancies there
r.get('/files/:id', (req, res) => {
  const id = +req.params.id, certs = Object.values(CERTS);
  const ok = myProperties(req).some(p => (p.detail?.files || []).some(f => f.fileId === id && certs.includes(f.fileType)) || rawTenancies(p).some(t => agreementOf(t)?.fileId === id));
  if (!ok) fail(404, 'not found'); sendFile(res, id);
});

r.get('/tenancy/:id', (req, res) => {
  const { tenancy, raw, p, signer } = findTenancy(req);
  res.json({ tenancy, property: toProperty(req, p), pid: p.id, signedAt: tenancy.landlordSignedAt || null, canSign: signer != null && !(raw && !agreementOf(raw)), waitingForAgreement: !!raw && raw.tenancy.stage === 5 && !agreementOf(raw) });
});
r.post('/tenancy/:id/sign', tx(req => {
  const { tenancy, raw, p, signer } = findTenancy(req);
  if (signer == null) fail(409, tenancy.landlordSignedAt ? 'you have already signed this contract' : 'this contract is not ready for your signature');
  const norm = s => text(s, 'name').replace(/\s+/g, ' ').toLowerCase();
  if (norm(req.body?.name) !== norm(req.user.name)) fail(400, 'type your full name exactly as shown');
  if (raw && +req.body.fileId !== agreementOf(raw)?.fileId) fail(409, 'your agent has changed the agreement. Reload the page to read it again');
  const signedAt = new Date().toISOString();
  if (raw) { // reflect the signature on the agent's tenancy
    const owners = (p.landlordIds || []).map(Number), was = raw.tenancy.landlords || [];
    const landlords = owners.map((id, i) => ({ ...was[i], ...(!was[i]?.signed && { signed: req.user.landlordIds.includes(id), ...(req.user.landlordIds.includes(id) && { signedAt, signedName: req.user.name }) }) }));
    const offer = raw.detail?.['landlord-offer-status'];
    const detail = offer?.landlordSignatures ? { ...raw.detail, 'landlord-offer-status': { ...offer, landlordSignatures: offer.landlordSignatures.map(s => (req.user.landlordIds.includes(s.landlordId) ? { ...s, tenancyAgreementSigned: true } : s)) } } : raw.detail;
    repo.update('tenancies', raw.id, { tenancy: { ...raw.tenancy, landlords, contractSignedByLandlord: landlords.every(l => l.signed) }, detail });
    moveOn(raw.id); if (repo.get('tenancies', raw.id).tenancy.stage === 7) notifyAgency('Everyone has signed', `All parties have signed the agreement for ${raw.property.address.address1}, ${raw.property.address.postcode}. You can now execute the tenancy.`, tenancyPage(raw.id));
  } else setState(req, { signed: { ...state(req).signed, [tenancy.id]: signedAt } });
  return { signedAt };
}));

// The offer notice and the reference report that the agent sent
const ownTenancy = req => (/^\d{1,15}$/.test(req.params.id) && myProperties(req).flatMap(rawTenancies).find(t => t.id === +req.params.id)) || fail(404, 'not found');
r.get('/offer/:id', (req, res) => res.json(offerFor(ownTenancy(req))));
r.get('/offer/:id/file', (req, res) => sendOffer(res, ownTenancy(req)));
r.post('/offer/:id', tx(req => answerOffer(ownTenancy(req), req.body, req.user)));
r.get('/report/:id', (req, res) => res.json(reportFor(ownTenancy(req))));
r.get('/report/:id/file', (req, res) => { const t = ownTenancy(req); reportFor(t); sendFile(res, t.detail.report.fileId); });
r.post('/report/:id', tx(req => approveReport(ownTenancy(req), req.body, req.user)));

// Terms of Business
const termsFor = req => myTerms(req).find(x => String(x.id) === req.params.id) || fail(404, 'not found');
r.get('/terms/:id', (req, res) => { const x = termsFor(req); res.json({ ...x, company: company(repo.get('landlords', x.landlordId)) }); });
r.post('/terms/:id/sign', tx(req => {
  const x = termsFor(req); if (x.status === 'signed') fail(409, 'these terms are already signed');
  const norm = s => text(s, 'name').replace(/\s+/g, ' ').toLowerCase(); if (norm(req.body?.name) !== norm(req.user.name)) fail(400, 'type your full name exactly as shown');
  if (req.body.version !== x.version) fail(409, 'your agent has changed these terms. Reload the page to read them again');
  notifyAgency('Terms of Business signed', `${req.user.name} signed the Terms of Business for ${x.address}.`, '/company/main/terms-of-business');
  return repo.update('terms', x.id, { status: 'signed', signedAt: new Date().toISOString(), signedBy: req.user.name });
}));

// Contact details, one per landlord record. The email is the sign-in identity, so only the agent can change it.
const toContact = l => ({ id: l.id, name: l.name, companyName: l.companyName ?? null, email: l.email, phone: l.phone || '', address: { address1: '', address2: '', city: '', postcode: '', ...Object.fromEntries(Object.entries(l.address || {}).map(([k, v]) => [k, v ?? ''])) } });
r.get('/contact', (req, res) => res.json(myLandlords(req).map(toContact)));
r.put('/contact/:id', (req, res) => {
  const l = req.user.landlordIds.includes(+req.params.id) && repo.get('landlords', req.params.id) || fail(404, 'landlord not found');
  const b = req.body || {};
  if ('email' in b && b.email !== l.email) fail(400, 'ask your agent to change your email, it is how you sign in');
  const name = text(b.name, 'name', { required: true }), phone = text(b.phone, 'phone', { max: 30 });
  if (phone && (!/^[+\d][\d\s()-]*$/.test(phone) || phone.replace(/\D/g, '').length < 7)) fail(400, 'phone is not valid');
  const a = Object.fromEntries(['address1', 'address2', 'city', 'postcode'].map(k => [k, text(b.address?.[k], k, { max: k === 'postcode' ? 12 : 200, required: k === 'address1' || k === 'postcode' })]));
  const c = l.detail?.contactDetails, renamed = name !== l.name, parts = name.split(/\s+/);
  repo.update('landlords', l.id, {
    name, phone, address: { ...l.address, ...a },
    ...(l.detail && { detail: { ...l.detail, ...(renamed && { fullname: name }), ...(c && { contactDetails: { ...c, phone, ...(renamed && { fullname: name, forename: parts[0], middlename: '', surname: parts.slice(1).join(' ') }), address: { ...c.address, line1: a.address1, line2: a.address2, line3: a.city, postcode: a.postcode } } }) } }),
  });
  res.json(toContact(repo.get('landlords', l.id)));
});
export default r;
