// Create/update/delete rules for every resource: validation, the nested document shapes the pages read,
// and links between landlords <-> properties <-> tenancies (kept in sync on both sides).
import crypto from 'node:crypto';
import { db, repo, RESOURCES } from './db.js';
import { agreementOf, currentTenancyIds, hasSignature, isEndingSoon, today, withOccupancy, withPolicyStatus } from './lifecycle.js';
import { agentOf, buildTenancy } from './crud-tenancy.js';
import { agentEmailChanged, agentRemoved } from './accounts.js';
import { note } from './journal.js';
import { filterOf } from './filters.js';
import { AML_STATUS, CERTIFICATES, CLAIM_STATUS, COUNTRIES, FEE_FREQUENCY, FEE_TYPES, feeText, goodReference, LETTING_RIGHTS, PROPERTY_TYPES, SCHEDULE_STATUS } from '../src/lib/tenancy.js';

const company = () => { const c = repo.kvGet('company'); return { id: c.id, name: c.name }; };
export const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
export const isEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e || '');
const need = (o, fields) => { for (const [k, label] of Object.entries(fields)) if (o[k] == null || !String(o[k]).trim()) fail(400, `${label} is required`); };
export const validDate = (v, label) => { if (v != null && v !== '' && (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(v) || isNaN(new Date(v)) || new Date(v.slice(0, 10)).toISOString().slice(0, 10) !== v.slice(0, 10))) fail(400, `${label} is not a valid date`); return v || null; };
const oneOf = (v, list, label) => { if (!list.includes(v)) fail(400, `${label} must be one of: ${list.join(', ')}`); };
const uniq = a => [...new Set(a)];
const idList = (v, resource, label) => {
  if (!Array.isArray(v)) fail(400, `${label} must be a list`);
  return uniq(v.map(Number)).map(id => { if (!Number.isInteger(id) || !repo.get(resource, id)) fail(400, `${label}: ${id} does not exist`); return id; });
};
const property = id => (/^\d+$/.test(String(id ?? '')) && repo.get('properties', id)) || fail(400, 'Choose an existing property');
export const lineAddr = a => ({ line1: a.address1 || '', line2: a.address2 || '', line3: a.city || '', postcode: a.postcode || '', country: a.country || null, countryCode: null, countryCodeAlpha2: null });
const shortAddress = p => [p.address.address1, p.address.address2, p.address.city, p.address.postcode].filter(Boolean).join(', ');
export const newToken = () => crypto.randomBytes(24).toString('base64url');
const save = (r, id, patch) => repo.update(r, id, patch);
const where = (r, fn) => repo.all(r).filter(fn);

const SERVICE_LEVELS = ['MANAGED_AND_RENT_COLLECTION', 'LET', 'RENT_COLLECTION'], CERTIFICATE_BY = ['agent', 'landlord'];

// Text fields may arrive as numbers; anything else that isn't text is refused
const TEXT = { landlords: ['name', 'email', 'phone', 'companyName'], applications: ['applicantName', 'applicantEmail', 'applicantPhoneNumber'], agents: ['fullname', 'email', 'job_role'], claims: ['notes'], terms: ['managementFee', 'text'], rent_payments: ['note', 'month'], tenancies: ['depositProvider'], policies: ['coverStartDate', 'coverEndDate'] };
function checkTypes(r, b) {
  const plain = (o, keys, name = k => k) => { for (const k of keys) if (typeof o[k] === 'number') o[k] = String(o[k]); else if (o[k] != null && typeof o[k] !== 'string') fail(400, `${name(k)} must be text`); };
  const object = (o, k) => { if (o[k] == null) delete o[k]; else if (typeof o[k] !== 'object' || Array.isArray(o[k])) fail(400, `${k} must be an object`); return o[k]; };
  plain(b, TEXT[r] || []);
  const a = object(b, 'address'), d = object(b, 'detail'); if (a) plain(a, Object.keys(a));
  if (d) for (const k of ['contactDetails', 'bankAccount', 'propertyService', 'section48Address']) { const x = object(d, k); if (x && k === 'bankAccount') plain(x, ['accountName', 'accountNumber', 'accountSortCode']); if (x && k === 'section48Address') plain(x, Object.keys(x)); }
  if (d) plain(d, ['listingsUrl', 'soReference', 'propertyRegistrationNumber', 'furnishing', 'registrationId', 'rentSmartWalesLicenseNumber', 'dateOfBirth', 'companyJobTitle']);
  return b;
}

// What an edit changed, for the tenancy's activity log
const STAGE = { 1: 'Draft', 2: 'Sign up', 3: 'Referencing', 4: 'Referencing', 5: 'Final signing', 7: 'All signed', 6: 'Complete' };
function changes(a, b) {
  const rent = t => (t.detail?.main?.monthlyRentalAmount?.amount ?? 0) / 100, people = t => (t.detail?.tenants || []).map(x => x.contactDetails?.fullname).join(', ');
  return [a.tenancy.stage !== b.tenancy.stage && `Status changed from ${STAGE[a.tenancy.stage]} to ${STAGE[b.tenancy.stage]}`, rent(a) !== rent(b) && `Rent changed from £${rent(a)} to £${rent(b)} a month`, a.tenancy.startDate?.slice(0, 10) !== b.tenancy.startDate && `Start date changed to ${b.tenancy.startDate}`, people(a) !== people(b) && `Tenants are now ${people(b) || 'none'}`,
    (a.tenancy.tenancyEndDate || '').slice(0, 10) !== (b.tenancy.tenancyEndDate || '') && `Tenancy end date ${b.tenancy.tenancyEndDate ? `set to ${b.tenancy.tenancyEndDate}` : 'removed'}`, (a.detail?.deposit?.amount || 0) !== (b.detail?.deposit?.amount || 0) && `Deposit changed to £${b.detail.deposit.amount}`].filter(Boolean);
}
function splitName(name) { const p = name.trim().split(/\s+/); return { forename: p[0], middlename: p.slice(1, -1).join(' '), surname: p.length > 1 ? p.at(-1) : '' }; }

// The optional parts of Terms of Business: set-up fee, letting rights, dates, certificates, services and clauses
function termsDetails(d) {
  if (d == null) return {}; if (typeof d !== 'object' || Array.isArray(d)) fail(400, 'details must be an object');
  const out = {}, words = (v, label) => { if (v != null && typeof v !== 'string' && typeof v !== 'number') fail(400, `${label} must be text`); const s = String(v ?? '').trim(); return s.length > 2000 ? fail(400, `${label} is too long`) : s; };
  for (const [k, label] of [['fee', 'Management fee'], ['setup', 'Set-up fee']]) if (d[k]) {
    oneOf(d[k].type, Object.keys(FEE_TYPES), label); if (!(+d[k].amount > 0) || (d[k].type === 'percent' && +d[k].amount > 100)) fail(400, `${label}: enter the amount`);
    out[k] = { type: d[k].type, amount: +d[k].amount, ...(k === 'setup' && { frequency: d.setup.frequency || 'One-off' }) }; if (k === 'setup') oneOf(out.setup.frequency, FEE_FREQUENCY, 'Set-up fee frequency');
  }
  if (d.lettingRights) { oneOf(d.lettingRights, Object.keys(LETTING_RIGHTS), 'Sole or multi agency'); out.lettingRights = d.lettingRights; }
  for (const [k, label] of [['initialRent', 'Initial rent'], ['deposit', 'Deposit']]) if (d[k] != null && d[k] !== '') out[k] = +d[k] >= 0 ? +d[k] : fail(400, `${label} must be a number`);
  for (const [k, label] of [['vacantFrom', 'Empty from'], ['readyFrom', 'Ready from']]) if (d[k]) out[k] = validDate(d[k], label).slice(0, 10);
  if (typeof d.rentProtection === 'boolean') out.rentProtection = d.rentProtection;
  for (const k of Object.keys(CERTIFICATES)) if (d[k]) { oneOf(d[k], CERTIFICATE_BY, 'Who arranges the certificate'); out[k] = d[k]; }
  for (const [k, label] of [['services', 'Service'], ['clauses', 'Clause']]) if (d[k] != null) { if (!Array.isArray(d[k]) || d[k].length > 50) fail(400, `${label}s must be a list`); out[k] = d[k].map(x => ({ title: words(x?.title, label), description: words(x?.description, label) })).filter(x => x.description); }
  return out;
}
// Each builder: (body, previous record | null, ctx) -> full record. Hooks run in the same transaction.
const RULES = {
  landlords: {
    build(b, prev) {
      const n = { companyName: null, phone: '', companyId: company().id, company: company(), amlCheck: null, aml: { amlCheck: null, supportsAml: true }, propertyIds: [], ...prev, ...b };
      need(n, { name: 'Name', email: 'Email' }); if (!isEmail(n.email)) fail(400, 'Email is not valid');
      n.name = n.name.trim(); n.email = n.email.trim(); if (b.detail) { validDate(b.detail.dateOfBirth, 'Date of birth'); if (b.detail.dateOfBirth > today()) fail(400, 'Date of birth is not valid'); }
      if ('aml' in b && prev) n.aml = prev.aml; // recorded with its history, see /aml
      n.address = { address1: '', address2: '', city: '', postcode: '', country: null, ...prev?.address, ...b.address };
      n.propertyIds = b.propertyIds ? idList(b.propertyIds, 'properties', 'Properties') : prev?.propertyIds || [];
      const old = prev?.detail || {};
      const c = { ...old.contactDetails, ...(prev?.name !== n.name && splitName(n.name)), ...Object.fromEntries(Object.entries(b.detail?.contactDetails || {}).filter(([, v]) => v != null)) };
      n.detail = { ...old, ...b.detail, fullname: n.name, email: n.email, companyName: n.companyName,
        contactDetails: { ...c, salutation: c.salutation || n.name, fullname: n.name, phone: n.phone || '', address: { ...old.contactDetails?.address, ...lineAddr(n.address) } },
        bankAccount: { accountName: '', accountNumber: '', accountSortCode: '', isJointAccount: null, ...old.bankAccount, ...b.detail?.bankAccount } };
      return n;
    },
    after(n, prev) {
      n.detail.id = n.id; save('landlords', n.id, { detail: n.detail });
      for (const id of n.propertyIds) linkLandlord(id, n.id, true);
      for (const id of prev?.propertyIds || []) if (!n.propertyIds.includes(id)) linkLandlord(id, n.id, false);
    },
    remove(l) {
      for (const p of where('properties', p => p.landlordIds?.includes(l.id))) linkLandlord(p.id, l.id, false);
      for (const r of ['landlord_requests', 'terms']) for (const x of where(r, x => x.landlordId === l.id)) repo.remove(r, x.id);
    },
  },

  properties: {
    build(b, prev) {
      const address = { address1: '', address2: '', city: '', postcode: '', country: 'England', ...prev?.address, ...b.address };
      need(address, { address1: 'Address line 1', city: 'Town or city', postcode: 'Postcode' });
      const n = { archived: false, serviceLevel: 'LET', licence: null, policies: [], ...prev, ...b, address,
        landlordIds: b.landlordIds ? idList(b.landlordIds, 'landlords', 'Landlords') : prev?.landlordIds || [],
        tenancyIds: prev?.tenancyIds || [], currentTenancies: prev?.currentTenancies || [] }; // derived from tenancies
      oneOf(n.serviceLevel, SERVICE_LEVELS, 'Service level');
      if (b.address?.country && !COUNTRIES.includes(b.address.country) && b.address.country !== prev?.address.country) fail(400, 'Choose the country'); const x = b.detail || {};
      if (x.type != null && !PROPERTY_TYPES.includes(x.type?.type)) fail(400, 'Choose the property type'); if (x.listingsUrl && !/^https?:\/\/\S+$/.test(x.listingsUrl)) fail(400, 'The listing link must start with https://'); if (x.propertyRegistrationNumber && !/^P-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(x.propertyRegistrationNumber)) fail(400, 'Registration number: use the format P-XXXX-XXXX'); validDate(x.propertyRegistrationDate, 'Registration date');
      if (x.soReference && x.soReference !== prev?.detail?.soReference && !goodReference(x.soReference)) fail(400, 'Payment reference: 6 to 18 letters, numbers, spaces or - . & /, and not all the same');
      for (const [k, label] of [['bathrooms', 'Bathrooms'], ['internalArea', 'Floor area']]) if (x[k] != null && x[k] !== '' && !(+x[k] >= 0)) fail(400, `${label} must be a number`);
      n.detail = { files: [], bedrooms: -1, furnishing: null, isHmo: false, facilities: [], propertyRegistrationStatus: 'window_not_open', companyId: company().id, ...prev?.detail, ...b.detail, ...address,
        propertyService: { mpan: null, mprn: null, billResponsibility: 'tenant', ...prev?.detail?.propertyService, ...b.detail?.propertyService }, managementServiceLevel: n.serviceLevel, archived: n.archived };
      return n;
    },
    after(n, prev) {
      n.detail.id = n.id; save('properties', n.id, { detail: n.detail });
      for (const id of n.landlordIds) linkProperty(id, n.id, true);
      for (const id of prev?.landlordIds || []) if (!n.landlordIds.includes(id)) linkProperty(id, n.id, false);
      if (!prev) for (const certificateType of ['eicr-certificate', 'epc-certificate']) create('certificates', { propertyId: n.id, certificateType });
      if (prev && (JSON.stringify(prev.address) !== JSON.stringify(n.address) || prev.archived !== n.archived)) { // records that hold a copy of the address
        const a = lineAddr(n.address);
        for (const t of where('tenancies', t => t.property.id === n.id)) save('tenancies', t.id, { property: { ...t.property, address: { ...n.address }, archived: n.archived }, ...(t.detail?.main && { detail: { ...t.detail, main: { ...t.detail.main, address: a } } }) });
        for (const c of where('certificates', c => c.propertyId === n.id)) save('certificates', c.id, { address: { ...n.address } });
        for (const r of ['moves', 'applications']) for (const x of where(r, x => +x.propertyId === n.id)) save(r, x.id, { propertyAddress: a });
        for (const x of where('policies', x => x.propertyId === n.id)) save('policies', x.id, { propertyAddress: a, address: a, propertyArchived: n.archived });
        for (const r of ['claims', 'landlord_requests', 'terms', 'rent_payments']) for (const x of where(r, x => x.propertyId === n.id)) save(r, x.id, { address: shortAddress(n) });
      }
    },
    remove(p) {
      const t = where('tenancies', t => t.property.id === p.id).length;
      if (t) fail(409, `This property has ${t} ${t === 1 ? 'tenancy' : 'tenancies'}. Delete them first, or archive the property.`);
      if (where('policies', x => x.propertyId === p.id && x.policyStatus === 'approved').length) fail(409, 'This property has an active rent protection policy. Cancel it first, or archive the property.');
      for (const id of p.landlordIds || []) linkProperty(id, p.id, false);
      for (const f of p.detail?.files || []) db.prepare('DELETE FROM files WHERE id = ? AND property_id = ?').run(+f.fileId || 0, p.id);
      for (const r of ['certificates', 'moves', 'applications', 'claims', 'landlord_requests', 'terms', 'policies']) for (const x of where(r, x => +x.propertyId === p.id)) repo.remove(r, x.id);
    },
  },

  tenancies: {
    build: (b, prev, ctx) => buildTenancy(b, prev, property(b.propertyId ?? prev?.property.id), ctx.user),
    after(n, prev, ctx) {
      if (prev && prev.property.id !== n.property.id) linkTenancy(prev.property.id, n.id, false);
      const what = !prev ? ['Added the tenancy'] : changes(prev, n); if (what.length) note(n.id, ctx.user, what.join('. '));
      const end = n.tenancy.tenancyEndDate || n.tenancy.endDate;
      linkTenancy(n.property.id, n.id, true, n.tenancy.stage === 6 && !(end && end.slice(0, 10) < today()));
      // executing the contract of a new tenancy adds the move in
      if (prev && prev.tenancy.stage !== 6 && n.tenancy.stage === 6 && !n.tenancy.isRenewal && !where('moves', m => +m.tenancyId === n.id && m.type === 'move-in').length) create('moves', { type: 'move-in', propertyId: n.property.id, tenancyId: n.id, moveDate: n.tenancy.startDate }, ctx);
    },
    remove(t) {
      linkTenancy(t.property.id, t.id, false);
      for (const m of where('moves', m => +m.tenancyId === t.id)) repo.remove('moves', m.id);
      for (const x of where('policies', x => +x.tenancyId === t.id)) save('policies', x.id, { tenancyId: null });
      for (const x of where('rent_payments', x => x.tenancyId === t.id)) repo.remove('rent_payments', x.id);
      for (const x of t.detail?.tenants || []) repo.kvRemove(`tenant_state:${x.id}`);
      repo.kvRemove(`test_services:${t.id}`); db.prepare('DELETE FROM files WHERE tenancy_id = ?').run(t.id);
    },
  },

  certificates: {
    build(b, prev) {
      const n = { certificateExpiresAt: null, ...prev, ...b }; const p = property(n.propertyId);
      n.propertyId = p.id; oneOf(n.certificateType, ['eicr-certificate', 'epc-certificate', 'gas-certificate'], 'Certificate type');
      n.certificateExpiresAt = validDate(n.certificateExpiresAt, 'Expiry date');
      if (where('certificates', c => c.propertyId === p.id && c.certificateType === n.certificateType && c.id !== prev?.id).length) fail(409, 'This property already has that certificate. Edit the existing one.');
      return { ...n, address: { ...p.address }, landlordUpload: undefined }; // agent's version now: the landlord can no longer remove it
    },
    after(n, prev) { // the property's document list shows the same expiry date
      if (!prev || prev.certificateExpiresAt === n.certificateExpiresAt) return;
      const p = repo.get('properties', n.propertyId); const files = p.detail?.files || [];
      const i = files.findLastIndex(f => f.fileType === n.certificateType);
      if (i >= 0) { files[i] = { ...files[i], expiresAt: n.certificateExpiresAt }; save('properties', p.id, { detail: { ...p.detail, files } }); }
    },
  },

  applications: {
    build(b, prev, ctx) {
      const n = { agentEmail: ctx.user?.email || null, applicantAddress: {}, applicantPhoneNumber: '', dateFormSent: new Date().toISOString(), applicationIsComplete: false, status: 'active', analysis: { score: null, status: 'unscored' }, ...prev, ...b };
      need(n, { applicantName: 'Applicant name', applicantEmail: 'Applicant email' }); if (!isEmail(n.applicantEmail)) fail(400, 'Applicant email is not valid');
      oneOf(n.status, ['active', 'archived'], 'Status'); validDate(n.dateFormSent, 'Date sent');
      const p = property(n.propertyId); return { ...n, token: prev?.token || newToken(), propertyId: p.id, propertyAddress: lineAddr(p.address) }; // the token opens the public form (apply.js)
    },
  },

  moves: {
    build(b, prev, ctx) {
      const n = { type: 'move-out', tenancyId: null, vacantPeriodId: null, billingDetails: null, createdBy: ctx.user?.name || 'Agent', createdAt: new Date().toISOString(), ...prev, ...b };
      oneOf(n.type, ['move-in', 'move-out'], 'Move type'); need(n, { moveDate: 'Move date' }); n.moveDate = validDate(n.moveDate, 'Move date').slice(0, 10);
      const p = property(n.propertyId); let t = null;
      if (n.tenancyId) { t = repo.get('tenancies', n.tenancyId); const kept = prev && String(prev.tenancyId) === String(n.tenancyId) && +prev.propertyId === p.id; if (!kept && t?.property.id !== p.id) fail(400, 'That tenancy is not at this property'); }
      const shift = d => new Date(new Date(n.moveDate).getTime() + d * 864e5).toISOString().slice(0, 10);
      n.propertyId = String(p.id); n.tenancyId = n.tenancyId ? String(n.tenancyId) : null; n.propertyAddress = lineAddr(p.address); // ids are strings here, as captured
      n.utilityMoves ||= ['council', 'water', 'electricity', 'gas'].map((type, i) => ({ id: `${Date.now()}${i}`, provider: null, type, status: 'created', statusReason: null, notifyOnly: false, moveSentAt: null, supplier: null, msn: null }));
      if (!Array.isArray(n.utilityMoves) || n.utilityMoves.some(u => !u?.type || !u.status)) fail(400, 'Utilities need a type and a status');
      if (!prev || String(prev.tenancyId) !== String(n.tenancyId)) n.contacts = [
        ...repo.getMany('landlords', p.landlordIds).map(l => ({ id: `l${l.id}`, type: 'landlord', tenantId: null, firstName: l.detail?.contactDetails?.forename || l.name, lastName: l.detail?.contactDetails?.surname || '' })),
        ...(t?.detail?.tenants || []).map(x => ({ id: `t${x.id}`, type: 'tenant', tenantId: String(x.id), firstName: x.contactDetails?.forename, lastName: x.contactDetails?.surname }))];
      n.meterReadingRange = prev?.moveDate === n.moveDate ? prev.meterReadingRange : { allowed: true, startDate: shift(-5), endDate: shift(5) };
      const read = k => ({ required: k === 'electricity', ...prev?.meterReadingRequirements?.[k], ...(n.meterReadings && { provided: !!n.meterReadings[k] }), ...(!prev && !n.meterReadings && { provided: false }) });
      n.meterReadingRequirements = { gas: read('gas'), electricity: read('electricity') };
      return n;
    },
  },

  policies: {
    build(b, prev) {
      const n = { tenancyId: null, provider: '', policyStatus: 'requested', renewalStatus: 'auto_renewing', productDescription: '', claimable: false, claimLink: null, cancellable: false, bedroom: null, renewal: null, ...prev, ...b };
      need(n, { coverStartDate: 'Start date', coverEndDate: 'End date' }); validDate(n.coverStartDate, 'Start date'); validDate(n.coverEndDate, 'End date');
      if (n.coverEndDate <= n.coverStartDate) fail(400, 'End date must be after the start date');
      oneOf(n.policyStatus, ['requested', 'approved', 'expired', 'cancelled'], 'Status');
      if (prev && (b.propertyId == null || b.propertyId === prev.propertyId) && !repo.get('properties', prev.propertyId || 0)) return n; // some captured policies have no property here
      const p = property(n.propertyId); const a = lineAddr(p.address);
      return { ...n, propertyId: p.id, address: a, propertyAddress: a, propertyArchived: !!p.archived };
    },
    after(n, prev) { if (!prev) save('policies', n.id, { policyId: n.id, uniqueReferenceNumber: `RPI${n.id}` }); },
    remove(x) { const c = where('claims', c => c.policyId === x.id).length; if (c) fail(409, `This policy has ${c} claim${c === 1 ? '' : 's'}. Delete ${c === 1 ? 'it' : 'them'} first.`); },
  },

  claims: {
    build(b, prev) {
      const n = { date: today(), status: 'Review pending', rentSchedule: 'Missing', amount: null, notes: '', ...prev, ...b };
      const pol = (/^\d+$/.test(String(n.policyId ?? '')) && repo.get('policies', n.policyId)) || fail(400, 'Choose an existing policy');
      validDate(n.date, 'Claim date'); if (n.status !== prev?.status) oneOf(n.status, CLAIM_STATUS, 'Status'); if (n.rentSchedule !== prev?.rentSchedule) oneOf(n.rentSchedule, SCHEDULE_STATUS, 'Rent schedule');
      if (n.paidDate) validDate(n.paidDate, 'Most recent payment'); if (n.paid != null && n.paid !== '' && !(+n.paid >= 0)) fail(400, 'Payments must be a number'); n.paid = +n.paid || 0; n.paidDate ||= null;
      if (n.amount != null && n.amount !== '' && !(+n.amount >= 0)) fail(400, 'Amount must be a number');
      const a = pol.propertyAddress || pol.address || {};
      return { ...n, policyId: pol.id, propertyId: pol.propertyId || null, policyReference: pol.uniqueReferenceNumber, amount: n.amount === '' || n.amount == null ? null : +n.amount, address: [a.line1, a.line2, a.line3, a.postcode].filter(Boolean).join(', ') };
    },
  },

  landlord_requests: {
    build(b, prev) {
      const n = { requested: today(), tenancyStart: null, charge: '', status: 'Pending', ...prev, ...b };
      const l = (/^\d+$/.test(String(n.landlordId ?? '')) && repo.get('landlords', n.landlordId)) || fail(400, 'Choose an existing landlord'); const p = property(n.propertyId);
      validDate(n.requested, 'Requested date'); n.tenancyStart = validDate(n.tenancyStart, 'Tenancy start'); oneOf(n.status, ['Pending', 'Approved', 'Declined'], 'Status');
      return { ...n, landlordId: l.id, propertyId: p.id, landlord: l.name, address: shortAddress(p) };
    },
  },

  agents: {
    build(b, prev) {
      const n = { type: '2', can_edit_company: false, job_role: null, address_1: '', address_2: '', address_3: '', postcode: '', ...prev, ...b };
      need(n, { fullname: 'Full name' }); if (!n.email && prev && !prev.email) return n; // captured without one
      need(n, { email: 'Email' }); if (!isEmail(n.email)) fail(400, 'Email is not valid');
      if (where('agents', a => a.id !== prev?.id && (a.email || '').toLowerCase() === n.email.toLowerCase()).length) fail(409, 'Another user already has that email');
      return n;
    },
    after(n, prev, ctx) { if (!prev) save('agents', n.id, { agent_id: String(n.id), user_id: String(n.id) }); else agentEmailChanged(n.id, n.email, ctx.user); },
    remove(a, ctx) { if (ctx.user?.agentId === a.id) fail(409, 'You cannot delete your own user'); agentRemoved(a.id, ctx.user); },
  },

  referencing: {
    build(b, prev) {
      const n = { outcome: null, tenancyType: 'AST', repositStatus: null, tab: 'open', ...prev, ...b };
      if (b.propertyId) n.address = { ...property(b.propertyId).address };
      if (!Array.isArray(n.applicants) || !n.applicants.length || n.applicants.some(a => typeof a?.fullName !== 'string' || !a.fullName.trim())) fail(400, 'At least one applicant with a full name is required');
      n.applicants = n.applicants.map((a, i) => ({ id: `${Date.now()}${i}`, email: '', phone: '', outcome: 'Pending Submission', sections: null, ...a }));
      n.outcome = n.outcome || null; oneOf(n.outcome, [null, 'accepted', 'declined'], 'Decision'); n.tab = n.outcome ? 'accepted' : 'open'; oneOf(n.tenancyType, ['AST', 'ASSURED'], 'Tenancy type');
      if (!n.address?.address1) fail(400, 'Address is required'); validDate(n.moveInDate, 'Move in date');
      return n;
    },
  },

  // Terms of Business between the agency and a landlord. The landlord signs them in the landlord hub (routes/landlord.js).
  terms: {
    build(b, prev, ctx) {
      if (prev?.status === 'signed') fail(409, 'These terms are signed and can no longer be changed. Add new ones instead.');
      const n = { serviceLevel: 'LET', managementFee: '', feeFrequency: 'Monthly', text: '', ...prev, ...b };
      const l = (/^\d+$/.test(String(n.landlordId ?? '')) && repo.get('landlords', n.landlordId)) || fail(400, 'Choose an existing landlord'), p = property(n.propertyId);
      if (!p.landlordIds?.includes(l.id)) fail(400, `${l.name} is not a landlord of this property`);
      n.details = termsDetails(n.details); if (n.details.fee) n.managementFee = feeText(n.details.fee);
      need(n, { managementFee: 'Fee', text: 'Terms' }); oneOf(n.serviceLevel, [...SERVICE_LEVELS, 'INTRODUCTION'], 'Service level'); oneOf(n.feeFrequency, FEE_FREQUENCY, 'Fee frequency');
      return { ...n, landlordId: l.id, propertyId: p.id, landlord: l.name, address: shortAddress(p), status: 'sent', version: (prev?.version || 0) + 1, signedAt: null, signedBy: null, createdAt: prev?.createdAt || new Date().toISOString(), createdBy: prev?.createdBy || ctx.user?.name || 'Agent' };
    },
  },

  // Rent received. What is due each month comes from the tenancies (rent.js).
  rent_payments: {
    build(b, prev, ctx) {
      const n = { note: '', ...prev, ...b }, t = (/^\d+$/.test(String(n.tenancyId ?? '')) && repo.get('tenancies', n.tenancyId)) || fail(400, 'Choose an existing tenancy');
      need(n, { date: 'Date' }); n.date = validDate(n.date, 'Date').slice(0, 10); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(n.month || '')) fail(400, 'Month is not valid');
      if (!(+n.amount > 0)) fail(400, 'Amount must be more than 0');
      return { ...n, amount: Math.round(n.amount * 100) / 100, tenancyId: t.id, propertyId: t.property.id, address: shortAddress(t.property), recordedBy: prev?.recordedBy || ctx.user?.name || 'Agent' };
    },
  },
};

function patchList(r, id, key, value, add) {
  const row = repo.get(r, id); if (!row) return;
  const list = row[key] || [];
  if (add !== list.includes(value)) save(r, id, { [key]: add ? [value, ...list] : list.filter(x => x !== value) });
}
const linkLandlord = (propertyId, landlordId, add) => patchList('properties', propertyId, 'landlordIds', landlordId, add);
const linkProperty = (landlordId, propertyId, add) => patchList('landlords', landlordId, 'propertyIds', propertyId, add);
function linkTenancy(propertyId, tenancyId, add, current = false) { patchList('properties', propertyId, 'tenancyIds', tenancyId, add); patchList('properties', propertyId, 'currentTenancies', tenancyId, add && current); }

const check = r => { if (!RESOURCES.includes(r)) fail(404, 'unknown resource ' + r); return r; };
export const checkId = id => { if (!/^\d{1,15}$/.test(String(id))) fail(400, 'id must be a whole number'); return +id; };
export const checkBody = b => { if (!b || typeof b !== 'object' || Array.isArray(b) || !Object.keys(b).length) fail(400, 'a JSON object with at least one field is required'); return b; };

export function create(r, body, ctx = {}) {
  check(r); const { id: wanted, ...b } = checkBody(body);
  if (wanted != null && repo.get(r, checkId(wanted))) fail(409, `${r} ${wanted} already exists`);
  const n = { ...RULES[r].build(checkTypes(r, b), null, ctx), id: wanted != null ? +wanted : repo.nextId(r) };
  if (r === 'tenancies') { n.tenancy.id = n.id; n.detail.main.id = n.id; }
  repo.create(r, n); RULES[r].after?.(n, null, ctx);
  return repo.get(r, n.id);
}
export function update(r, id, body, ctx = {}) {
  const prev = repo.get(check(r), checkId(id)); if (!prev) fail(404, 'not found');
  const { id: _, ...b } = checkBody(body);
  const n = { ...RULES[r].build(checkTypes(r, b), prev, ctx), id: prev.id };
  save(r, prev.id, n); RULES[r].after?.(n, prev, ctx);
  return repo.get(r, prev.id);
}
export function remove(r, id, ctx = {}) {
  const row = repo.get(check(r), checkId(id)); if (!row) fail(404, 'not found');
  RULES[r].remove?.(row, ctx); repo.remove(r, row.id);
  return { ok: true };
}

// ---- Property documents: metadata in property.detail.files, content in the files table ----
const DOC_TYPES = ['epc-certificate', 'eicr-certificate', 'gas-certificate', 'other'];
const MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
const docsProperty = id => repo.get('properties', checkId(id)) || fail(404, 'not found');
const setCertificate = (propertyId, certificateType, certificateExpiresAt) => {
  if (certificateType === 'other') return;
  const c = where('certificates', c => c.propertyId === propertyId && c.certificateType === certificateType)[0];
  c ? save('certificates', c.id, { certificateExpiresAt, landlordUpload: undefined }) : create('certificates', { propertyId, certificateType, certificateExpiresAt });
};
const latestExpiry = (files, type) => files.findLast(f => f.fileType === type)?.expiresAt || null;
export function storeFile(b, { propertyId = null, tenancyId = null }) {
  const fileName = String(b.fileName).trim().slice(0, 200), mime = MIME[fileName.split('.').pop().toLowerCase()] || fail(400, 'Upload a PDF, image or Word document');
  const content = Buffer.from(String(b.data).replace(/^data:[^,]*,/, ''), 'base64'); if (!content.length) fail(400, 'The file is empty');
  if (content.length > 10e6) fail(400, 'Files can be up to 10 MB');
  const fileId = repo.nextId('files', Math.max(0, ...where('properties', () => true).flatMap(x => (x.detail?.files || []).map(f => +f.fileId || 0))));
  db.prepare('INSERT INTO files (id, property_id, tenancy_id, name, mime, content) VALUES (?, ?, ?, ?, ?, ?)').run(fileId, propertyId, tenancyId, fileName, mime, content);
  return { fileName, fileUrl: `/api/files/${fileId}`, fileId };
}
export function sendFile(res, id) {
  const f = db.prepare('SELECT * FROM files WHERE id = ?').get(checkId(id)); if (!f) fail(404, 'not found');
  res.setHeader('x-content-type-options', 'nosniff'); res.attachment(f.name); res.type(f.mime); res.send(Buffer.from(f.content));
}
export function addDocument(propertyId, b) {
  const p = docsProperty(propertyId); checkBody(b); oneOf(b.fileType, DOC_TYPES, 'Document type'); need(b, { fileName: 'File', data: 'File' });
  const expiresAt = validDate(b.expiresAt, 'Expiry date'); if (b.fileType !== 'other' && !expiresAt) fail(400, 'Certificates need an expiry date');
  const file = { fileType: b.fileType, ...storeFile(b, { propertyId: p.id }), documentName: b.documentName || null, expiresAt, fileData: null };
  save('properties', p.id, { detail: { ...p.detail, files: [...(p.detail?.files || []), file] } });
  setCertificate(p.id, b.fileType, expiresAt);
  return file;
}
function editDocument(propertyId, fileId, b) {
  const p = docsProperty(propertyId); const files = p.detail?.files || []; const i = files.findIndex(f => String(f.fileId) === String(fileId)); if (i < 0) fail(404, 'not found');
  const old = files[i]; const next = { ...old, ...(b.fileName && { fileName: String(b.fileName) }), ...(b.fileType && { fileType: b.fileType }), ...('expiresAt' in b && { expiresAt: validDate(b.expiresAt, 'Expiry date') }) };
  oneOf(next.fileType, [...DOC_TYPES, old.fileType], 'Document type'); files[i] = next;
  save('properties', p.id, { detail: { ...p.detail, files } });
  for (const t of uniq([old.fileType, next.fileType])) if (t.endsWith('certificate')) setCertificate(p.id, t, latestExpiry(files, t));
  return next;
}
export function removeDocument(propertyId, fileId) {
  const p = docsProperty(propertyId); const all = p.detail?.files || []; const f = all.find(f => String(f.fileId) === String(fileId)) || fail(404, 'not found');
  const files = all.filter(x => x !== f); save('properties', p.id, { detail: { ...p.detail, files } });
  db.prepare('DELETE FROM files WHERE id = ? AND property_id = ?').run(+f.fileId || 0, p.id);
  if (f.fileType.endsWith('certificate')) setCertificate(p.id, f.fileType, latestExpiry(files, f.fileType));
  return { ok: true };
}

// ---- Tenancy documents (detail.files): the agreement that everyone signs, the tenancy guide, and others. Tenants see all of them, landlords the agreement ----
const TENANCY_DOCS = ['agreement', 'terms', 'guide', 'deposit', 'other'];
const docsTenancy = id => repo.get('tenancies', checkId(id)) || fail(404, 'not found');
const saveTenancyFiles = (t, files) => save('tenancies', t.id, { detail: { ...t.detail, files } });
const keepSigned = t => { if (agreementOf(t) && hasSignature(t)) fail(409, 'People have already signed this agreement. To replace it, first set the status back to Referencing, which clears the signatures.'); };
function addTenancyDocument(id, b, user) {
  const t = docsTenancy(id); checkBody(b); oneOf(b.type, TENANCY_DOCS, 'Document type'); need(b, { fileName: 'File', data: 'File' });
  if (b.type === 'agreement') keepSigned(t);
  const file = { type: b.type, ...storeFile(b, { tenancyId: t.id }), addedAt: new Date().toISOString(), addedBy: user?.name || 'Agent' };
  saveTenancyFiles(t, [...(t.detail?.files || []), file]); return file;
}
function removeTenancyDocument(id, fileId) {
  const t = docsTenancy(id), all = t.detail?.files || [], f = all.find(f => String(f.fileId) === String(fileId)) || fail(404, 'not found');
  if (f === agreementOf(t)) keepSigned(t);
  saveTenancyFiles(t, all.filter(x => x !== f)); db.prepare('DELETE FROM files WHERE id = ? AND tenancy_id = ?').run(f.fileId, t.id);
  return { ok: true };
}

export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
export const tx = fn => (req, res) => {
  const out = transaction(() => fn(req, { user: req.user }));
  res.status(req.method === 'POST' ? 201 : 200).json(out);
};

// Facts that depend on today's date are worked out when a record is read
const SHOW = { properties: withOccupancy, policies: withPolicyStatus };
export const VIEWS = { tenancies: { open: () => t => t.tenancy.stage !== 6, current: () => { const ids = currentTenancyIds(); return t => ids.has(t.id); }, ending: () => isEndingSoon } }; // ?view=
export const inUse = () => { const archived = new Set(repo.all('properties').filter(p => p.archived).map(p => p.id)); return x => !archived.has(x.propertyId); };
const ALWAYS = { certificates: inUse };

export function crudRoutes(app) {
  // small id + label lists for pickers
  app.get('/api/options/properties', (req, res) => res.json(repo.all('properties').map(p => ({ id: p.id, label: shortAddress(p), archived: !!p.archived })).sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }))));
  app.get('/api/options/landlords', (req, res) => res.json(repo.all('landlords').map(l => ({ id: l.id, label: `${l.name} (${l.email})` })).sort((a, b) => a.label.localeCompare(b.label))));
  app.get('/api/options/agents', (req, res) => res.json({ me: agentOf(req.user)?.id ?? null, agents: repo.all('agents').filter(a => a.email).map(a => ({ id: a.id, label: a.fullname.replace(/\s+/g, ' ') })) }));
  app.get('/api/options/policies', (req, res) => res.json(repo.all('policies').map(x => ({ id: x.id, label: `${x.uniqueReferenceNumber} · ${Object.values(x.propertyAddress || x.address || {}).filter(Boolean).join(', ')}` }))));

  // Money laundering checks are done elsewhere; this records the result, with its history
  app.post('/api/landlords/:id/aml', tx((req, ctx) => {
    const l = repo.get('landlords', checkId(req.params.id)) || fail(404, 'not found'), b = checkBody(req.body), date = validDate(b.date, 'Date')?.slice(0, 10) || today(), text = typeof b.note === 'string' ? b.note.trim().slice(0, 1000) : ''; oneOf(b.status, Object.keys(AML_STATUS), 'AML status');
    const entry = { status: b.status, date, note: text, by: ctx.user?.name || 'Agent', at: new Date().toISOString() };
    return repo.update('landlords', l.id, { aml: { ...l.aml, supportsAml: true, amlCheck: { ...l.aml?.amlCheck, status: b.status, completedAt: b.status === 'satisfactory' ? date : null } }, detail: { ...l.detail, amlHistory: [...(l.detail?.amlHistory || []), entry] } });
  }));
  app.post('/api/properties/:id/documents', tx(req => addDocument(req.params.id, req.body)));
  app.put('/api/properties/:id/documents/:fileId', tx(req => editDocument(req.params.id, req.params.fileId, checkBody(req.body))));
  app.delete('/api/properties/:id/documents/:fileId', tx(req => removeDocument(req.params.id, req.params.fileId)));
  app.post('/api/tenancies/:id/documents', tx((req, ctx) => addTenancyDocument(req.params.id, req.body, ctx.user)));
  app.delete('/api/tenancies/:id/documents/:fileId', tx(req => removeTenancyDocument(req.params.id, req.params.fileId)));
  app.get('/api/files/:id', (req, res) => {
    sendFile(res, req.params.id);
  });

  app.get('/api/:resource', (req, res) => {
    const { q, limit, offset, sort, view, ...rest } = req.query, r = check(req.params.resource), show = SHOW[r] || (x => x), split = own => Object.fromEntries(Object.entries(rest).filter(([k]) => k.startsWith('f_') === own)), where = split(false);
    const chosen = filterOf(r, Object.fromEntries(Object.entries(split(true)).map(([k, v]) => [k.slice(2), v]))), base = view ? (VIEWS[r]?.[view] || fail(400, 'unknown view'))() : ALWAYS[r]?.();
    const list = repo.list(r, { q, limit, offset, sort, where, filter: base && chosen ? x => base(x) && chosen(x) : base || chosen });
    res.json({ ...list, results: list.results.map(show) });
  });
  app.get('/api/:resource/:id', (req, res) => { const r = check(req.params.resource), row = repo.get(r, checkId(req.params.id)) || fail(404, 'not found'); res.json(SHOW[r]?.(row) ?? row); });
  app.post('/api/:resource', tx((req, ctx) => create(req.params.resource, req.body, ctx)));
  app.put('/api/:resource/:id', tx((req, ctx) => update(req.params.resource, req.params.id, req.body, ctx)));
  app.delete('/api/:resource/:id', tx((req, ctx) => remove(req.params.resource, req.params.id, ctx)));
}
