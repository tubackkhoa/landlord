// Tenant portal API. Everything is scoped to the signed-in tenant: ?t=<tenant id> selects one of their own
// tenancies (one tenant id per tenancy; default = newest), any other id is a 404.
// Data = the agent's tenancy records, or the captured portal responses (kv 'tenant') for a captured tenant without one.
// Edits live in kv 'tenant_state:<tenant id>'; the phone number is also written to the tenancy record.
import { Router } from 'express';
import { repo } from '../db.js';
import { sendFile, tx } from '../crud.js';
import { sharesOf } from '../tenancy-people.js';
import { agreementOf, canSignNow, guideWaits, moveInPayment, moveOn, nextStep, paymentDue, tenantSteps } from '../lifecycle.js';
import { documentsOf, GOV_GUIDE } from '../documents.js';
import { FILE_TYPES, HOUSING, tenantReferences } from '../references.js';
import { EMPLOYMENT } from '../apply.js';
import { notifyAgency, tenancyPage } from '../notify.js';
import { canPayOnline, checkPayments, paymentsOf, tenantPays } from '../payments.js';
import { BILLS_HELP, hasFloors, HOME_TYPES, MOVE_IN_TASKS } from '../../shared/application.js';

const r = Router();
const captured = () => repo.kvGet('tenant') || {};
const ep = k => captured()[k];
const capturedId = () => ep('GET /api/v2/tenant/:n')?.id;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const pounds = m => (m?.amount ?? 0) / 100;

// ---------- state ----------
const stateOf = id => repo.kvGet(`tenant_state:${id}`) || {};
const setState = (id, patch) => { repo.kvSet(`tenant_state:${id}`, { ...stateOf(id), ...patch }); return stateOf(id); }; // undefined removes a key
// marketing, phone and the deletion request belong to the person, so they are kept on all of their tenant ids
const setAccount = (req, patch) => req.user.tenantIds.forEach(id => setState(id, patch));
const readState = req => {
  const s = { ...stateOf(req.tid) };
  for (const id of req.user.tenantIds) { const o = stateOf(id); for (const k of ['marketing', 'phone', 'deleteRequestedAt']) s[k] ??= o[k]; }
  return s;
};

// ---------- validation ----------
const obj = b => (b && typeof b === 'object' && !Array.isArray(b) ? b : fail(400, 'invalid request body'));
const text = (v, label, { required = true, max = 80 } = {}) => {
  if (v == null || v === '') return required ? fail(400, `${label} is required`) : '';
  if (typeof v !== 'string') fail(400, `${label} is not valid`);
  const s = v.trim();
  if (!s && required) fail(400, `${label} is required`);
  return s.length > max ? fail(400, `${label} is too long`) : s;
};
const phone = (v, required = true) => {
  const s = text(v, 'Phone number', { required, max: 25 });
  if (s && (!/^\+?[\d\s().-]+$/.test(s) || !/^\d{7,15}$/.test(s.replace(/\D/g, '')))) fail(400, 'Phone number is not valid');
  return s;
};
const oneOf = (v, list, label) => (v == null || v === '' ? null : list.includes(v) ? v : fail(400, `${label} is not valid`));
const bool = (v, label) => (v == null ? false : typeof v === 'boolean' ? v : fail(400, `${label} must be true or false`));
const yesNo = (v, question) => (typeof v === 'boolean' ? v : fail(400, `Answer the question: ${question}`));
const count = (v, label, min, max) => { const n = v == null || v === '' ? NaN : Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : fail(400, `${label} must be a number from ${min} to ${max}`); };
const TITLES = ['Mr', 'Mrs', 'Ms', 'Miss', 'Mx', 'Dr'];
const marketing = b => ({ email: bool(b.email, 'email'), sms: bool(b.sms, 'sms'), phone: bool(b.phone, 'phone') });
const guarantor = (b, req) => {
  const g = { title: oneOf(b.title, TITLES, 'Title'), firstName: text(b.firstName, 'First name'), lastName: text(b.lastName, 'Last name'), email: text(b.email, 'Email', { max: 200 }).toLowerCase(), phone: phone(b.phone, false) };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email)) fail(400, 'Email is not valid');
  if (g.email === req.user.email) fail(400, "The guarantor's email must be different from yours");
  return g;
};
// Only these fields are stored per application step; anything else in the request is dropped
const STEPS = {
  yourDetails: b => (b.confirmed !== true ? fail(400, 'Please confirm that your details are correct') : b.electronicDocuments !== true ? fail(400, 'Please agree to receive your documents electronically') : { confirmed: true, electronicDocuments: true, title: oneOf(b.title, TITLES, 'Title'), firstName: text(b.firstName, 'First name'), lastName: text(b.lastName, 'Last name'), phoneNumber: phone(b.phoneNumber) }),
  tenancyDocuments: b => (b.reviewed === true ? { reviewed: true } : fail(400, 'Please confirm you have read the terms')),
  tenancyGuide: b => ({ signature: text(b.signature, 'Signature', { max: 120 }) }),
  metadata: b => {
    const isStudent = yesNo(b.isStudent, 'are you a full-time student?'), firstTimeRenting = yesNo(b.firstTimeRenting, 'is this your first time renting?');
    const propertyType = oneOf(b.propertyType, HOME_TYPES, 'Property type') || fail(400, 'Choose the property type'), bedrooms = count(b.bedrooms, 'Bedrooms', 0, 20), occupants = count(b.occupants, 'The number of people', 1, 50), households = count(b.households, 'The number of households', 1, occupants);
    return { isStudent, firstTimeRenting, propertyType, ...(hasFloors(propertyType) && { aboveGroundFloor: yesNo(b.aboveGroundFloor, 'is it above the ground floor?') }), bedrooms, occupants, households, utilitiesHelp: oneOf(b.utilitiesHelp, Object.keys(BILLS_HELP), 'Help with bills') || fail(400, 'Say whether you would like help with the bills') };
  },
  marketingPreferences: b => marketing(obj(b.marketing ?? b)),
};
const stepOf = req => (Object.hasOwn(STEPS, req.params.step) ? req.params.step : fail(404, 'unknown application step'));

// Someone can only confirm or sign what they opened here. state.opened = the ids of those files
const newestOf = (t, type) => documentsOf(t).findLast(f => f.type === type);
const mustHaveOpened = (req, t, ...types) => { const seen = stateOf(req.tid).opened || []; for (const f of types.map(k => t && newestOf(t, k)).filter(Boolean)) if (!seen.includes(f.fileId)) fail(409, `Open the document first: ${f.fileName}`); };

const place = t => [t.property.address.address1, t.property.address.postcode].filter(Boolean).join(', ');
// ---------- the tenant's own records ----------
const records = req => repo.getMany('tenancies', req.user.tenancyIds);
const ownRow = (tenancy, ids) => tenancy.detail?.tenants?.find(t => ids.includes(t.id));
function savePhone(req, value) {
  for (const tenancy of records(req)) {
    const tenants = tenancy.detail.tenants.map(t => (req.user.tenantIds.includes(t.id) ? { ...t, contactDetails: { ...t.contactDetails, phone: value } } : t));
    repo.update('tenancies', tenancy.id, { detail: { ...tenancy.detail, tenants } });
  }
  setAccount(req, { phone: value });
}

const address = a => a && { line1: a.line1 ?? a.address1, line2: a.line2 ?? a.address2, line3: a.line3 ?? a.city, postcode: a.postcode, country: a.country };
// Fields of the tenant's own row the portal needs (no date of birth, income or referencing data)
const ownTenant = t => ({
  id: t.id, stage: t.stage, email: t.email, rent: +t.rent || 0, holdingDeposit: +t.holdingDeposit || 0, securityDeposit: +t.securityDeposit || 0,
  contactDetails: t.contactDetails || {}, payment: t.payment, needsGuarantor: !!t.needsGuarantor, guarantorName: t.guarantor?.name || null, allSigned: t.allSigned, signedAt: t.signedAt || null,
});
const listItem = (tenancy, ids) => {
  const m = tenancy.detail?.main || {}, a = address(m.address || tenancy.property?.address) || {}, own = ownRow(tenancy, ids);
  return { id: tenancy.id, tenant_id: own.id, stage: tenancy.tenancy.stage, address1: a.line1, address2: a.line2, address3: a.line3, postcode: a.postcode, start_date: tenancy.tenancy.startDate, end_date: tenancy.tenancy.tenancyEndDate ?? tenancy.tenancy.endDate };
};

function fromRecords(tenancy, tid) {
  const d = tenancy.detail, m = d.main || {}, raw = d.tenants.find(t => t.id === tid), tenant = ownTenant(raw), c = tenant.contactDetails;
  const signedUp = tenant.stage > 2; // past sign up, so the agent already has these steps
  const company = repo.kvGet('company') || {};
  const consultant = repo.all('agents').find(a => [m.agentConsultantId, m.agentId].some(id => id != null && [+a.agent_id, +a.user_id].includes(+id)));
  const due = raw.moveInMonies?.amountOutstanding > 0, ownDue = paymentDue(tenancy, raw), pay = moveInPayment(tenancy), bank = company.bankAccount?.accountNumber ? company.bankAccount : null;
  return {
    tenant,
    status: {
      yourDetails: { completed: signedUp, latestDetails: { title: c.title, firstName: c.forename, lastName: c.surname, email: tenant.email } },
      tenancyDocuments: { completed: signedUp, hasTenancyGuide: !!m.tenancyGuide }, tenancyGuide: { completed: signedUp }, metadata: { completed: signedUp, isStudent: raw.isStudent }, marketingPreferences: { completed: signedUp },
    },
    tenancy: { id: tenancy.id, stage: tenancy.tenancy.stage, address: address(m.address || tenancy.property?.address), tenancyType: m.tenancyType, monthlyRent: pounds(m.monthlyRentalAmount), coTenants: d.tenants.filter(t => t.id !== tid).map(t => t.contactDetails?.fullname).filter(Boolean) },
    summary: { tenancyId: tenancy.id, stage: tenancy.tenancy.stage, startDate: tenancy.tenancy.startDate, endDate: tenancy.tenancy.tenancyEndDate ?? tenancy.tenancy.endDate },
    documents: [...documentsOf(tenancy).map(f => ({ id: f.fileId, type: f.type, kind: f.name, name: f.fileName, url: `/api/tenant/files/${f.fileId}?t=${tid}` })), ...((d.files || []).some(f => f.type === 'guide') ? [] : [{ id: 'gov', type: 'link', kind: 'Tenancy Guide', ...GOV_GUIDE }])], steps: tenantSteps(tenancy),
    next: nextStep(tenancy, raw), guideToSign: guideWaits(tenancy, raw) ? tenancy.detail.guideRevision.fileId : null, rentShare: sharesOf(tenancy)[tid], canSign: canSignNow(tenancy) && !raw.allSigned, waitingForAgreement: tenancy.tenancy.stage === 5 && !agreementOf(tenancy),
    moveInMonies: ownDue ? { shouldPay: true, online: canPayOnline(tenancy, raw), processing: paymentsOf(tenancy.id).some(x => x.mode === 'live' && x.status === 'processing'), amountOutstanding: pay.total, parts: pay, openBankingDetails: { accountName: bank?.accountName || null, accountNumber: bank?.accountNumber, sortCode: bank?.accountSortCode, paymentReference: m.standingOrderReference } } : { shouldPay: due, amountOutstanding: due ? raw.moveInMonies.amountOutstanding : 0, openBankingDetails: { accountName: null, paymentReference: raw.payment?.moveinMoniesReference } },
    agent: { companyName: company.name, contactDetails: { fullname: consultant?.fullname } },
    deposit: d.deposit && { type: d.deposit.type, amount: d.deposit.amount, provider: d.deposit.provider, holder: d.deposit.holder },
    actions: [], marketing: { email: false, sms: false, phone: false },
  };
}
function fromCapture() {
  const t = ep('GET /api/v2/tenant/:n'), y = ep('GET /api/v2/tenant/:n/tenancy') || {};
  return {
    tenant: ownTenant(t), status: ep('GET /api/v2/tenant/:n/tenancy-application/status') || {},
    tenancy: { id: y.id, stage: t.stage, address: y.address, tenancyType: y.tenancyType, monthlyRent: pounds(y.monthlyRentalAmount), coTenants: (y.tenants || []).filter(x => x.id !== t.id).map(x => x.name) },
    summary: ep('GET /api/v2/tenant/:n/tenancy-summary'), documents: [], steps: Object.keys(STEPS).filter(k => !['tenancyDocuments', 'tenancyGuide'].includes(k)), canSign: false, moveInMonies: ep('GET /api/v2/tenant/:n/move-in-monies/status'),
    agent: ep('GET /api/v2/tenant/:n/agent'), deposit: ep('GET /api/v2/tenancy/:n/depositinfo'), actions: ep('GET /api/v2/tenant/:n/actions')?.actions || [],
    marketing: ep('GET /api/v2/tenant/:n/tenancy-application/marketing-preferences'),
  };
}

function me(req) {
  const s = readState(req), rows = records(req), row = rows.find(x => ownRow(x, [req.tid]));
  const isCaptured = !row && req.tid === capturedId();
  if (!isCaptured && !row) fail(404, 'tenancy not found');
  const out = structuredClone(isCaptured ? fromCapture() : fromRecords(row, req.tid));
  // the record wins, so a phone number corrected by the agent shows here too
  const phoneNow = (row ? ownRow(row, [req.tid]).contactDetails?.phone : null) || s.phone || out.tenant.contactDetails.phone || '';
  out.tenant.contactDetails = { ...out.tenant.contactDetails, phone: phoneNow };
  for (const [k, v] of Object.entries(s.application || {})) out.status[k] = { ...out.status[k], completed: true, latestDetails: { ...out.status[k]?.latestDetails, ...v } };
  const list = rows.map(x => listItem(x, req.user.tenantIds));
  if (isCaptured && !row) list.unshift(...(ep('POST /api/v2/bridge/get_all_user_tenancys')?.data || []).map(x => ({ id: +x.id, tenant_id: +x.tenant_id, stage: +x.stage, address1: x.address1, address2: x.address2, address3: x.address3, postcode: x.postcode, start_date: x.start_date, end_date: x.end_date })));
  const { guarantor: g = null, deleteRequestedAt = null, application = {}, references: r0 = {}, opened = [], moveInTasks = [] } = s, references = Object.fromEntries(['files', 'answers', 'submittedAt', 'note', 'passedAt', 'rejectedAt'].filter(k => r0[k]).map(k => [k, r0[k]])); // the agent's checks and what referees wrote stay with the agent
  const actions = [...out.actions];
  if (out.next) actions.push(out.next);
  else if (isCaptured && out.steps.some(k => !out.status[k]?.completed)) actions.push({ title: 'Complete your tenancy application', to: `/tenant-application-preview/${req.tid}` });
  if (out.moveInMonies?.shouldPay && out.next?.key !== 'pay') actions.push({ title: 'Pay your move in monies', to: `/tenant_contract_signed/${req.tid}` });
  if (!phoneNow) actions.push({ title: 'Add your phone number', to: '/settings' });
  if (out.tenant.needsGuarantor && !out.tenant.guarantorName && !g) actions.push({ title: 'Provide a guarantor', to: `/provide-guarantor/${req.tid}` });
  return { ...out, actions, tenancies: list, marketing: s.marketing || out.marketing, state: { guarantor: g, deleteRequestedAt, application, references, opened, moveInTasks } };
}

// ---------- routes ----------
r.use((req, res, next) => {
  const q = req.query.t;
  req.tid = q === undefined ? req.user.id : typeof q === 'string' && /^\d+$/.test(q) ? +q : NaN;
  if (!req.user.tenantIds.includes(req.tid)) return res.status(404).json({ error: 'tenancy not found' });
  next();
});
r.get('/me', (req, res) => res.json(me(req)));
r.get('/broadband', (req, res) => {
  const offers = ep('GET /api/v2/tenant/:n/broadband-offers') || [], own = String(capturedId());
  // the captured links carry that tenant's id as a tracking reference
  res.json(offers.map(o => ({ ...o, link: o.link?.replaceAll(own, '') })));
});

r.put('/phone', (req, res) => { savePhone(req, phone(obj(req.body).phone)); res.json(me(req)); });
r.put('/marketing', (req, res) => { setAccount(req, { marketing: marketing(obj(req.body)) }); res.json(me(req)); });

r.get('/files/:id', (req, res) => {
  if (!records(req).some(t => documentsOf(t).some(f => f.fileId === +req.params.id))) fail(404, 'not found');
  const id = +req.params.id, opened = stateOf(req.tid).opened || []; if (!opened.includes(id)) setState(req.tid, { opened: [...opened, id] });
  sendFile(res, id);
});

r.get('/references/options', (req, res) => res.json({ housing: HOUSING, employment: EMPLOYMENT, files: FILE_TYPES }));
tenantReferences(r, { row: req => records(req).find(x => ownRow(x, [req.tid])), reply: me });

// The tenant signs by typing their name. The agreement has to be there to read, and it can't change after the first signature
r.post('/sign', tx(req => {
  const t = records(req).find(x => ownRow(x, [req.tid])) || fail(404, 'tenancy not found'), own = ownRow(t, [req.tid]);
  if (own.allSigned) fail(409, 'You have already signed this agreement'); if (!canSignNow(t)) fail(409, 'This agreement is not ready for your signature');
  if (+req.body?.fileId !== agreementOf(t).fileId) fail(409, 'Your agent has changed the agreement. Reload the page to read it again');
  const norm = s => text(s, 'Name', { max: 200 }).replace(/\s+/g, ' ').toLowerCase(), name = own.contactDetails?.fullname || req.user.name; if (norm(req.body?.name) !== norm(name)) fail(400, 'Type your full name exactly as shown'); mustHaveOpened(req, t, 'agreement');
  repo.update('tenancies', t.id, { detail: { ...t.detail, tenants: t.detail.tenants.map(x => (x.id === own.id ? { ...x, allSigned: true, signedAt: new Date().toISOString(), signedName: name } : x)) } });
  moveOn(t.id); if (repo.get('tenancies', t.id).tenancy.stage === 7) notifyAgency('Everyone has signed', `All parties have signed the agreement for ${place(t)}. You can now execute the tenancy.`, tenancyPage(t.id));
  return me(req);
}));

// A guide that was changed after the application
r.post('/guide', tx(req => {
  const t = records(req).find(x => ownRow(x, [req.tid])) || fail(404, 'tenancy not found'), own = ownRow(t, [req.tid]); if (!guideWaits(t, own)) fail(409, 'There is no new guide to sign');
  if (+req.body?.fileId !== t.detail.guideRevision.fileId) fail(409, 'Your agent has changed the guide. Reload the page to read it again');
  const norm = s => text(s, 'Name', { max: 200 }).replace(/\s+/g, ' ').toLowerCase(), name = own.contactDetails?.fullname || req.user.name; if (norm(req.body?.name) !== norm(name)) fail(400, 'Type your full name exactly as shown'); mustHaveOpened(req, t, 'guide');
  setState(req.tid, { guideSigned: { fileId: t.detail.guideRevision.fileId, at: new Date().toISOString(), name } }); return me(req);
}));

r.put('/application/:step', tx(req => {
  const step = stepOf(req), value = STEPS[step](obj(req.body)), t = records(req).find(x => ownRow(x, [req.tid]));
  if (step === 'tenancyDocuments') mustHaveOpened(req, t, 'terms', 'agreement'); if (step === 'tenancyGuide') mustHaveOpened(req, t, 'guide');
  setState(req.tid, { application: { ...stateOf(req.tid).application, [step]: value } });
  if (step === 'yourDetails') savePhone(req, value.phoneNumber);
  if (step === 'marketingPreferences') setAccount(req, { marketing: value });
  finishApplication(req);
  return me(req);
}));
r.delete('/application/:step', (req, res) => {
  const step = stepOf(req), application = { ...stateOf(req.tid).application };
  if (!(step in application)) fail(404, 'this step has not been saved');
  delete application[step];
  setState(req.tid, { application });
  res.json(me(req));
});

const ownRecord = req => { const t = records(req).find(x => ownRow(x, [req.tid])) || fail(404, 'tenancy not found'); return [t, ownRow(t, [req.tid])]; };
r.post('/pay', async (req, res) => res.status(201).json(await tenantPays(...ownRecord(req))));
r.post('/pay/check', async (req, res) => { await checkPayments(ownRecord(req)[0]); res.json(me(req)); });

// The move-in checklist: what this tenant ticked off themselves
r.put('/move-in-tasks/:key', (req, res) => {
  const { key } = req.params; if (!MOVE_IN_TASKS.includes(key)) fail(404, 'unknown task'); if (typeof req.body?.done !== 'boolean') fail(400, 'done must be true or false');
  setState(req.tid, { moveInTasks: MOVE_IN_TASKS.filter(k => (k === key ? req.body.done : stateOf(req.tid).moveInTasks?.includes(k))) }); res.json(me(req));
});

// The last step finishes this tenant's sign up; when everyone is done, the tenancy goes on to referencing
function finishApplication(req) {
  const t = records(req).find(x => ownRow(x, [req.tid])), own = t && ownRow(t, [req.tid]); if (!own || own.stage > 2) return;
  const done = stateOf(req.tid).application || {}; if (!tenantSteps(t).every(k => done[k])) return;
  repo.update('tenancies', t.id, { detail: { ...t.detail, tenants: t.detail.tenants.map(x => (x.id === own.id ? { ...x, stage: 4 } : x)) } });
  notifyAgency('A tenant completed their application', `${own.contactDetails?.fullname} completed the application for ${place(t)}. Their reference form comes next.`, tenancyPage(t.id));
  moveOn(t.id);
}

const currentGuarantor = req => stateOf(req.tid).guarantor || fail(404, 'no guarantor request');
r.get('/guarantor', (req, res) => res.json(currentGuarantor(req)));
r.post('/guarantor', (req, res) => {
  if (stateOf(req.tid).guarantor) fail(409, 'a guarantor request already exists');
  res.status(201).json(setState(req.tid, { guarantor: { ...guarantor(obj(req.body), req), requestedAt: new Date().toISOString() } }).guarantor);
});
r.put('/guarantor', (req, res) => {
  const cur = currentGuarantor(req);
  res.json(setState(req.tid, { guarantor: { ...guarantor({ ...cur, ...obj(req.body) }, req), requestedAt: cur.requestedAt, updatedAt: new Date().toISOString() } }).guarantor);
});
r.delete('/guarantor', (req, res) => { currentGuarantor(req); setState(req.tid, { guarantor: undefined }); res.json({ ok: true }); });

r.post('/delete-request', (req, res) => {
  const deleteRequestedAt = readState(req).deleteRequestedAt || new Date().toISOString();
  setAccount(req, { deleteRequestedAt }); res.status(201).json({ deleteRequestedAt });
});
r.delete('/delete-request', (req, res) => {
  if (!readState(req).deleteRequestedAt) fail(404, 'no deletion request');
  setAccount(req, { deleteRequestedAt: undefined }); res.json({ ok: true });
});
export default r;
