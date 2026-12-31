// Create / edit / delete dialogs for every agent resource.
//   const crud = useCrud(reload);  crud.add('claims', { policyId }), crud.edit('claims', row), crud.del('claims', row)
//   render {crud.ui} once; pass crud.version to ResourceTable so the list refreshes.
import { useState } from 'react';
import { Modal, Form, FormField, Button } from './ui';
import { api, useApi, addr, CERT_TYPES, TITLES } from '../lib/api';
import { CLAIM_STATUS, COUNTRIES, DEPOSIT_SCHEMES, depositWeeks, follow, FREQUENCY, maxDeposit, monthlyRent, PROPERTY_TYPES, RENT_DAYS, SCHEDULE_STATUS, TYPES } from '../lib/tenancy';
import { ClauseList } from './ClauseList';
import { LandlordForm } from './LandlordForm';
import { TermsForm } from './TermsForm';
import '../crud.css';

const today = () => new Date().toISOString().slice(0, 10);
const day = v => (v || '').slice(0, 10);
const opts = o => Object.entries(o);
const f = (name, label, type, extra) => ({ name, label, type, ...extra });
const req = { required: true };
const STAGE_OPTIONS = [[1, 'Draft'], [2, 'Sign up'], [3, 'Referencing'], [5, 'Final signing'], [7, 'Final signing: all signed'], [6, 'Complete']];
const DOC_TYPES = [...opts(CERT_TYPES), ['other', 'Other document']];
const CLAIMS = CLAIM_STATUS.map(x => [x, x]), SCHEDULE = SCHEDULE_STATUS.map(x => [x, x]);
const MOVE_STATUS = [['created', 'Created'], ['sent', 'In progress'], ['supplier-identified', 'Supplier identified'], ['succeeded', 'Completed'], ['failed', 'Failed'], ['cancelled', 'Cancelled'], ['not-applicable', 'N/A']];
const PROPERTY = f('propertyId', 'Property', 'select', { ...req, from: 'properties' });
const LEVELS = [['MANAGED_AND_RENT_COLLECTION', 'Fully managed'], ['LET', 'Let only'], ['RENT_COLLECTION', 'Rent collection']];
const REF_OUTCOMES = ['Pending Submission', 'In Review', 'Attention Required', 'Pass', 'Fail', 'Not Available'].map(x => [x, x]);
export const TENANCY_DOCS = [['agreement', 'Tenancy agreement'], ['terms', 'Written statement of terms'], ['guide', 'Tenancy guide'], ['deposit', 'Deposit protection information'], ['other', 'Other document']];
const FILE = f('file', 'File (PDF, image or Word, up to 10 MB)', 'file', { ...req, accept: '.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx' });
const without = (v, ...keys) => Object.fromEntries(Object.entries(v).filter(([k]) => !keys.includes(k)));

export const readFile = file => new Promise((ok, no) => {
  if (file.size > 10e6) return no(new Error('Files can be up to 10 MB'));
  const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('Could not read the file')); r.readAsDataURL(file);
});

// noun, name(row) for the delete dialog, fields(row|null), read(row) -> form values, write(values, row) -> request body
const SPECS = {
  landlords: {
    noun: 'landlord', name: r => r.name, note: 'They are unlinked from their properties and can no longer sign in.',
  },
  properties: {
    noun: 'property', name: r => addr(r.address), note: 'Its certificates, documents, applications and utility moves are deleted too.',
    fields: r => [f('address1', 'Address line 1', 'text', req), f('address2', 'Address line 2'), f('city', 'Town or city', 'text', req), f('postcode', 'Postcode', 'text', req), f('country', 'UK country', 'select', { ...req, options: COUNTRIES.map(x => [x, x]) }),
      f('type', 'Property type', 'select', { options: [['', 'Not set'], ...PROPERTY_TYPES.map(x => [x, x[0].toUpperCase() + x.slice(1)])] }), f('typeOther', 'What kind of property?', 'text', { show: v => v.type === 'other' }),
      f('serviceLevel', 'Service level', 'select', { ...req, options: LEVELS }),
      f('landlordIds', 'Landlords', 'checklist', { from: 'landlords' }), f('bedrooms', 'Bedrooms (0 for a studio)', 'number'), f('bathrooms', 'Bathrooms', 'number'), f('internalArea', 'Floor area (m²)', 'number'), f('furnishing', 'Furnishing', 'select', { options: [['', 'Not set'], ['furnished', 'Furnished'], ['part-furnished', 'Part furnished'], ['unfurnished', 'Unfurnished']] }),
f('listingsUrl', 'Link to the property listing', 'url'), f('soReference', 'Payment reference for new tenancies (6 to 18 characters)'), f('propertyRegistrationNumber', 'Property registration number (P-XXXX-XXXX)'), f('propertyRegistrationDate', 'Property registration date', 'date'),
      f('gas', 'Does the property have gas?', 'select', { options: [['', 'Not known'], ['yes', 'Yes'], ['no', 'No']] }), f('hasDayNight', 'Separate day and night electricity meters (Economy 7)', 'checkbox'),
      f('billResponsibility', 'Who gets the bills while the property is empty?', 'select', { options: [['tenant', 'Not decided'], ['landlord', 'Landlord'], ['agent', 'Agent']] }), f('mpan', 'Electricity MPAN'), f('mprn', 'Gas MPRN'),
      f('isHmo', 'This is an HMO', 'checkbox'), f('hmoLicenceExpiryDate', 'HMO licence expiry', 'date', { show: v => v.isHmo }), ...(r ? [f('archived', 'Archived', 'checkbox')] : [])],
    initial: { serviceLevel: 'MANAGED_AND_RENT_COLLECTION', landlordIds: [], billResponsibility: 'tenant', country: 'England' },
    read: r => { const d = r.detail || {}, s = d.propertyService || {}; return { ...r.address, serviceLevel: r.serviceLevel, landlordIds: r.landlordIds || [], bedrooms: d.bedrooms >= 0 ? d.bedrooms : '', country: r.address.country || 'England', type: d.type?.type || '', typeOther: d.type?.other || '', bathrooms: d.bathrooms ?? '', internalArea: d.internalArea ?? '', listingsUrl: d.listingsUrl || '', soReference: d.soReference || '', propertyRegistrationNumber: d.propertyRegistrationNumber || '', propertyRegistrationDate: day(d.propertyRegistrationDate), gas: s.gasKnown || s.hasGas ? (s.hasGas ? 'yes' : 'no') : '', hasDayNight: !!s.hasDayNight, furnishing: d.furnishing || '', billResponsibility: s.billResponsibility || 'tenant', mpan: s.mpan, mprn: s.mprn, isHmo: d.isHmo, hmoLicenceExpiryDate: day(d.hmoLicenceExpiryDate), archived: r.archived }; },
    write: v => ({ address: { address1: v.address1, address2: v.address2 || '', city: v.city, postcode: v.postcode, country: v.country }, serviceLevel: v.serviceLevel, landlordIds: v.landlordIds, archived: !!v.archived,
      detail: { bedrooms: v.bedrooms === '' || v.bedrooms == null ? -1 : +v.bedrooms, type: v.type ? { type: v.type, other: (v.type === 'other' && v.typeOther) || null } : null, bathrooms: v.bathrooms === '' || v.bathrooms == null ? null : +v.bathrooms, internalArea: v.internalArea === '' || v.internalArea == null ? null : +v.internalArea, listingsUrl: v.listingsUrl || null, soReference: v.soReference || null, propertyRegistrationNumber: v.propertyRegistrationNumber || null, propertyRegistrationDate: v.propertyRegistrationDate || null, furnishing: v.furnishing || null, isHmo: !!v.isHmo, hmoLicenceExpiryDate: (v.isHmo && v.hmoLicenceExpiryDate) || null, propertyService: { billResponsibility: v.billResponsibility, hasGas: v.gas === 'yes', gasKnown: !!v.gas, hasDayNight: !!v.hasDayNight, mpan: v.mpan || null, mprn: v.mprn || null } } }),
  },
  tenancies: { noun: 'tenancy', name: r => `${addr(r.property.address)}, starting ${day(r.tenancy.startDate)}`, note: 'Its utility moves, documents and rent payments are deleted too, and its tenants can no longer see it.' },
  certificates: {
    noun: 'certificate', name: r => `${CERT_TYPES[r.certificateType]} for ${addr(r.address)}`,
    fields: () => [f('certificateExpiresAt', 'Expiry date (empty = missing)', 'date')],
    read: r => ({ certificateExpiresAt: day(r.certificateExpiresAt) }), write: v => ({ certificateExpiresAt: v.certificateExpiresAt || null }),
  },
  documents: {
    noun: 'document', name: r => r.fileName, path: r => `/properties/${r.propertyId}/documents`, id: r => r.fileId,
    fields: r => [...(r ? [] : [PROPERTY]), f('fileType', 'Document type', 'select', { ...req, options: DOC_TYPES }), f('expiresAt', 'Expiry date', 'date', { required: true, show: v => v.fileType !== 'other' }), ...(r ? [f('fileName', 'File name', 'text', req)] : [FILE])],
    read: r => ({ fileType: r.fileType, fileName: r.fileName, expiresAt: day(r.expiresAt) }),
    write: async (v, r) => ({ fileType: v.fileType, expiresAt: v.expiresAt || null, fileName: r ? v.fileName : v.file.name, ...(!r && { data: await readFile(v.file) }) }),
  },
  applications: {
    noun: 'application', name: r => r.applicantName, addNote: 'Next you get a link to the application form, to email or copy.',
    fields: r => [PROPERTY, f('applicantName', 'Applicant name', 'text', req), f('applicantEmail', 'Applicant email', 'email', req), f('applicantPhoneNumber', 'Applicant phone'), ...(r ? [f('applicationIsComplete', 'Application completed', 'checkbox'), f('status', 'Status', 'select', { ...req, options: [['active', 'Active'], ['archived', 'Archived']] })] : [])],
    read: r => r, write: v => ({ propertyId: v.propertyId, applicantName: v.applicantName, applicantEmail: v.applicantEmail, applicantPhoneNumber: v.applicantPhoneNumber || '', ...('status' in v && { applicationIsComplete: !!v.applicationIsComplete, status: v.status }) }),
  },
  moves: {
    noun: 'utility move', name: r => `${r.type === 'move-in' ? 'Move in' : 'Move out'} on ${r.moveDate}`, addNote: 'Recorded here only. Suppliers are not contacted.',
    fields: r => [PROPERTY, f('type', 'Move type', 'select', { ...req, options: [['move-out', 'Move out'], ['move-in', 'Move in']] }), f('moveDate', 'Date of move', 'date', req), f('tenancyId', 'Tenancy', 'select', { from: 'tenancies' }),
      ...(r?.utilityMoves || []).map((u, i) => f('u' + i, `${u.type[0].toUpperCase()}${u.type.slice(1)} status`, 'select', { ...req, options: MOVE_STATUS })), ...(r ? [f('electricity', 'Electricity meter reading'), f('gas', 'Gas meter reading')] : [])],
    initial: { type: 'move-out', moveDate: today() },
    read: r => ({ propertyId: +r.propertyId, type: r.type, moveDate: r.moveDate, tenancyId: r.tenancyId || '', ...Object.fromEntries(r.utilityMoves.map((u, i) => ['u' + i, u.status])), ...r.meterReadings }),
    write: (v, r) => ({ propertyId: v.propertyId, type: v.type, moveDate: v.moveDate, tenancyId: v.tenancyId || null, ...(r && { utilityMoves: r.utilityMoves.map((u, i) => ({ ...u, status: v['u' + i] })), ...((v.electricity || v.gas || r.meterReadings) && { meterReadings: { electricity: v.electricity || '', gas: v.gas || '' } }) }) }),
  },
  policies: {
    noun: 'policy', name: r => r.uniqueReferenceNumber,
    fields: () => [f('policyStatus', 'Status', 'select', { ...req, options: [['requested', 'Requested'], ['approved', 'Approved'], ['expired', 'Expired'], ['cancelled', 'Cancelled']] }), f('renewalStatus', 'Renewal status', 'select', { options: [['auto_renewing', 'Auto renewing'], ['opted_out', 'Opted out'], ['', 'Not set']] }), f('coverStartDate', 'Start date', 'date', req), f('coverEndDate', 'End date', 'date', req)],
    read: r => ({ ...r, renewalStatus: r.renewalStatus || '' }), write: v => ({ policyStatus: v.policyStatus, renewalStatus: v.renewalStatus || null, coverStartDate: v.coverStartDate, coverEndDate: v.coverEndDate }),
  },
  claims: {
    noun: 'claim', name: r => `claim for ${r.address}`, addNote: 'Recorded here only. The insurer is not contacted.',
    fields: () => [f('policyId', 'Policy', 'select', { ...req, from: 'policies' }), f('date', 'Claim date', 'date', req), f('amount', 'Rent owed (£)', 'number'), f('status', 'Status', 'select', { ...req, options: CLAIMS }), f('rentSchedule', 'Rent schedule', 'select', { ...req, options: SCHEDULE }), f('paid', 'Total payments made to date (£)', 'number'), f('paidDate', 'Most recent payment', 'date'), f('notes', 'Notes', 'textarea')],
    initial: { date: today(), status: 'Review pending', rentSchedule: 'Missing' }, read: r => ({ ...r, paid: r.paid || '', paidDate: r.paidDate || '' }), write: v => without(v, 'id', 'address', 'policyReference', 'propertyId'),
  },
  landlord_requests: {
    noun: 'landlord request', name: r => `request from ${r.landlord}`,
    fields: () => [f('landlordId', 'Landlord', 'select', { ...req, from: 'landlords' }), PROPERTY, f('requested', 'Requested', 'date', req), f('tenancyStart', 'Tenancy start', 'date'), f('charge', 'You charge (£)', 'number'), f('status', 'Status', 'select', { ...req, options: ['Pending', 'Approved', 'Declined'].map(x => [x, x]) })],
    initial: { requested: today(), status: 'Pending' }, read: r => r, write: v => without(v, 'id', 'landlord', 'address'),
  },
  tenancy_documents: {
    noun: 'document', name: r => r.fileName, path: r => `/tenancies/${r.tenancyId}/documents`, id: r => r.fileId, addNote: 'The tenants can open it. The landlord can open the tenancy agreement.',
    fields: () => [f('type', 'Document type', 'select', { ...req, options: TENANCY_DOCS }), FILE],
    write: async v => ({ type: v.type, fileName: v.file.name, data: await readFile(v.file) }),
  },
  terms: {
    noun: 'terms', name: r => `the terms with ${r.landlord}`,
  },
  rent_payments: {
    noun: 'payment', name: r => `the payment of £${r.amount}`,
    fields: () => [f('amount', 'Amount received (£)', 'number', req), f('date', 'Date received', 'date', req), f('note', 'Note')],
    initial: { date: today() }, read: r => r, write: v => ({ tenancyId: v.tenancyId, month: v.month, amount: v.amount, date: v.date, note: v.note || '' }),
  },
  products: {
    noun: 'product', name: r => r.productCode, path: () => '/rent-protection/products',
    fields: () => [f('productCode', 'Product', 'text', req), f('provider', 'Provider', 'text', req), f('months', 'Term (months)', 'number', req), f('rentFrom', 'Lowest monthly rent (£)', 'number'), f('rentTo', 'Highest monthly rent (£)', 'number', req), f('fee', 'Provider fee (£)', 'number', req), f('paymentPlan', 'Payment', 'select', { ...req, options: [['One-off', 'One-off'], ['Monthly', 'Monthly']] }), f('price', 'Landlord price (£, empty = not set)', 'number')],
    initial: { months: 12, rentFrom: 0, paymentPlan: 'One-off' },
    read: r => ({ productCode: r.productCode, provider: r.provider, months: r.months, rentFrom: r.rentRange.from.amount / 100, rentTo: r.rentRange.to.amount / 100, fee: r.goodlordFee.amount / 100, paymentPlan: r.paymentPlan, price: r.price ? r.price.amount / 100 : '' }), write: v => v,
  },
  referencing: {
    noun: 'reference', name: r => `the references of ${r.applicants.map(a => a.fullName).join(', ')}`, addNote: 'Use this to keep track of references. No checks are carried out here, and applicants are not contacted.',
    fields: r => [...(r ? [] : [PROPERTY, f('people', 'Applicants, one per line: name, email, phone', 'textarea', req)]), f('moveInDate', 'Move in date', 'date'), f('tenancyType', 'Tenancy type', 'select', { ...req, options: [['ASSURED', 'Assured Tenancy'], ['AST', 'AST']] }),
      ...(r ? [...r.applicants.map((a, i) => f('a' + i, a.fullName, 'select', { ...req, options: [...REF_OUTCOMES, ...(REF_OUTCOMES.some(([k]) => k === a.outcome) || !a.outcome ? [] : [[a.outcome, a.outcome]])] })), f('outcome', 'Decision', 'select', { options: [['', 'Not decided'], ['accepted', 'Accepted'], ['declined', 'Declined']] })] : [])],
    initial: { tenancyType: 'ASSURED' }, read: r => ({ moveInDate: day(r.moveInDate), tenancyType: r.tenancyType, outcome: r.outcome || '', ...Object.fromEntries(r.applicants.map((a, i) => ['a' + i, a.outcome || 'Pending Submission'])) }),
    write: (v, r) => ({ moveInDate: v.moveInDate || null, tenancyType: v.tenancyType, ...(r ? { outcome: v.outcome || null, applicants: r.applicants.map((a, i) => ({ ...a, outcome: v['a' + i] })) }
      : { propertyId: +v.propertyId, applicants: v.people.split('\n').map(l => l.split(',').map(x => x.trim())).filter(l => l[0]).map(([fullName, email = '', phone = '']) => ({ fullName, email, phone })) }) }),
  },
};

export function useCrud(onDone) {
  const [d, setD] = useState(null); // { mode, r, row, preset }
  const [version, bump] = useState(0);
  const close = () => setD(null);
  const done = async (mode, result) => { close(); bump(n => n + 1); await onDone?.(mode, result); };
  return {
    version,
    add: (r, preset = {}) => setD({ mode: 'add', r, preset }), edit: (r, row) => setD({ mode: 'edit', r, row }), del: (r, row) => setD({ mode: 'del', r, row }),
    ui: d && (d.mode === 'del' ? <DeleteModal d={d} close={close} done={done} /> : d.r === 'tenancies' ? <TenancyModal d={d} close={close} done={done} /> : OWN_FORMS[d.r] ? <OwnForm d={d} close={close} done={done} /> : <EditModal d={d} close={close} done={done} />),
  };
}

// Bigger forms with their own component
const OWN_FORMS = { landlords: (row, onSaved) => <LandlordForm landlord={row} onSaved={onSaved} />, terms: (row, onSaved, preset) => <TermsForm terms={row} preset={preset} onSaved={onSaved} /> };
const OwnForm = ({ d: { mode, r, row, preset }, close, done }) => <Modal wide title={`${mode === 'edit' ? 'Edit' : 'Add'} ${SPECS[r].noun}`} onClose={close}>{OWN_FORMS[r](row, x => done(mode, x), preset)}</Modal>;

export const RowActions = ({ crud, r, row }) => (
  <span className="row-actions" onClick={e => e.stopPropagation()}>
    <button className="btn ghost sm" onClick={() => crud.edit(r, row)}>Edit</button>
    <button className="btn ghost sm" onClick={() => crud.del(r, row)}>Delete</button>
  </span>
);
export const actionsCol = (crud, r) => ({ key: '_a', title: '', render: row => <RowActions crud={crud} r={r} row={row} /> });

const pathOf = (r, row) => SPECS[r].path?.(row) || '/' + r;
const idOf = (r, row) => SPECS[r].id?.(row) ?? row.id;

function DeleteModal({ d: { r, row }, close, done }) {
  const s = SPECS[r];
  return (
    <Modal title={`Delete ${s.noun}`} onClose={close}>
      <p>Delete <b>{s.name(row)}</b>? This cannot be undone.</p>{s.note && <p className="muted">{s.note}</p>}
      <Form fields={[]} submitLabel="Delete" onSubmit={async () => { await api(`${pathOf(r, row)}/${idOf(r, row)}`, { method: 'DELETE' }); await done('del', row); }} />
    </Modal>
  );
}

function EditModal({ d: { mode, r, row, preset }, close, done }) {
  const s = SPECS[r], fields = s.fields(mode === 'edit' ? row : null), uses = k => fields.some(x => x.from === k);
  const P = useApi(uses('properties') ? '/options/properties' : null), L = useApi(uses('landlords') ? '/options/landlords' : null), Y = useApi(uses('policies') ? '/options/policies' : null);
  const T = useApi(uses('tenancies') ? '/tenancies' : null, { limit: 1000, 'property.id': row ? +row.propertyId : preset?.propertyId });
  const lists = { properties: P.data, landlords: L.data, policies: Y.data, tenancies: T.data?.results.map(t => ({ id: t.id, label: `${addr(t.property.address)}, from ${day(t.tenancy.startDate)}` })) };
  const loading = fields.some(x => x.from && !lists[x.from]);
  const withOptions = fields.map(x => (x.from ? { ...x, options: [...(x.type === 'select' && !x.required ? [['', 'None']] : []), ...(lists[x.from] || []).map(o => [o.id, o.label])] } : x));
  const submit = async v => {
    const body = await s.write(v, mode === 'edit' ? row : null);
    const out = mode === 'edit' ? await api(`${pathOf(r, row)}/${idOf(r, row)}`, { method: 'PUT', body }) : await api(pathOf(r, v), { method: 'POST', body });
    await done(mode, out);
  };
  return (
    <Modal title={`${mode === 'edit' ? 'Edit' : 'Add'} ${s.noun}`} onClose={close}>
      {mode === 'add' && s.addNote && <p className="muted">{s.addNote}</p>}
      {loading ? <p>Loading…</p> : <Form fields={withOptions} initial={mode === 'edit' ? s.read(row) : { ...s.initial, ...preset }} onSubmit={submit} submitLabel={mode === 'edit' ? 'Save changes' : `Add ${s.noun}`} />}
    </Modal>
  );
}

const TENANCY_FIELDS = [f('type', 'Tenancy type', 'select', { ...req, options: opts(TYPES) }), f('stage', 'Status', 'select', { ...req, options: STAGE_OPTIONS }), f('startDate', 'Start date', 'date', req),
  // assured tenancies have no fixed term, so a new one has no end date; "ending" dates are only for tenancies that exist
  f('endDate', 'Contract end date', 'date', { show: (v, row) => v.type === 'AST' || !!row?.tenancy.endDate }),
  f('tenancyEndDate', 'Tenancy end date (only if it is ending)', 'date', { show: (v, row) => !!row }),
  f('rentFrequency', 'How often is rent paid?', 'select', { ...req, options: opts(FREQUENCY) }), f('rentAmount', 'Rent each time (£)', 'number', req), f('rentDay', 'Rent is paid on', 'select', { options: [['', 'The day the tenancy starts'], ...RENT_DAYS.map(x => [x, x])], show: v => v.rentFrequency === 'every-calendar-month' }), f('firstPayment', 'First payment, only if the first period is shorter (£)', 'number'), f('firstPaymentDate', 'First rent payment on (empty = the start date)', 'date'), f('depositType', 'Kind of deposit', 'select', { ...req, options: [['TRADITIONAL', 'Traditional deposit'], ['ALTERNATIVE', 'Other deposit alternative'], ['NONE', 'There is no deposit']] }), f('deposit', 'Security deposit (£)', 'number', { show: v => v.depositType !== 'NONE' }), f('holdingDeposit', 'Holding deposit already paid (£, optional)', 'number'), f('holdingDepositDeadline', 'Holding deposit deadline, if you agreed on more than 15 days', 'date', { show: v => +v.holdingDeposit > 0 }), f('depositProvider', 'Deposit scheme', 'select', { show: v => v.depositType === 'TRADITIONAL' }), f('depositHolder', 'Who looks after the deposit?', 'select', { options: [['Agent', 'Agent'], ['Landlord', 'Landlord']], show: v => v.depositType === 'TRADITIONAL' }), f('depositRegisteredDate', 'Deposit protected on', 'date', { show: (v, row) => !!row }),
  // assured tenancies carry on instead of being renewed
  f('isRenewal', 'This is a renewal', 'checkbox', { show: (v, row) => !!row && (v.type === 'AST' || row.tenancy.isRenewal) })];
const MORE_FIELDS = [f('countersigner', 'Who signs the agreement for the landlord?', 'select', { options: [['landlord', 'Landlord'], ['agent', 'Agent']] }), f('standingOrderReference', 'Payment reference (6 to 18 characters)'), f('billsManaged', 'The landlord or agent pays bills', 'checkbox'), f('petsAllowed', 'Pets are allowed', 'checkbox'), f('billsNote', 'Which bills?', 'text', { show: v => v.billsManaged })];
const TENANT_FIELDS = [f('title', 'Title', 'select', { options: [['', '–'], ...TITLES.map(x => [x, x])] }), f('forename', 'First name', 'text', req), f('surname', 'Last name', 'text', req)];
const perMonth = v => (+v.rentAmount > 0 ? monthlyRent(v.rentAmount, v.rentFrequency) : 0);
// The terms of a saved tenancy as form values
function termsOf(d) {
  const m = d.main || {}, r = m.rentDetails || {}, t = m.terms || {}, known = FREQUENCY[r.paymentFrequency];
  return { rentFrequency: known ? r.paymentFrequency : 'every-calendar-month', rentAmount: ((known && r.amount?.amount) ?? m.monthlyRentalAmount?.amount ?? 0) / 100, rentDay: r.chosen ? r.dayOfMonth : '', firstPayment: t.firstPayment ?? '', firstPaymentDate: t.firstPaymentDate || '', holdingDepositDeadline: t.holdingDepositDeadline || '', depositType: d.deposit?.type || 'TRADITIONAL', depositHolder: d.deposit?.holder || 'Agent',
    countersigner: t.countersigner || 'landlord', standingOrderReference: '', billsManaged: !!t.billsManaged, billsNote: t.billsNote || '', petsAllowed: !!m.petsAllowed, clauses: m.additionalClauses || [], specialConditions: m.specialConditions || [] };
}
function TenancyModal({ d: { mode, row, preset }, close, done }) {
  const adding = mode !== 'edit', tenancy = adding ? null : row;
  const { data: props } = useApi('/options/properties'), { data: staff } = useApi(adding ? '/options/agents' : null);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [v, setV] = useState(() => {
    if (mode !== 'edit') return { type: 'ASSURED', stage: 1, startDate: today(), depositProvider: 'DPS Custodial', deposit: '', rentFrequency: 'every-calendar-month', depositType: 'TRADITIONAL', depositHolder: 'Agent', countersigner: '', clauses: [], specialConditions: [], tenants: preset?.type === 'EXTERNAL' ? [] : [{ key: 1 }], ...preset };
    const t = row.tenancy, d = row.detail || {};
    return { propertyId: row.property.id, type: t.type, stage: t.stage === 4 ? 3 : t.stage, startDate: day(t.startDate), endDate: day(t.endDate), tenancyEndDate: day(t.tenancyEndDate), ...termsOf(d), deposit: d.deposit?.amount ?? '', holdingDeposit: (d.main?.holdingDepositTotalAmount?.amount ?? 0) / 100 || '', depositProvider: d.deposit?.provider || '', depositRegisteredDate: day(d.deposit?.registeredDate), isRenewal: t.isRenewal,
      tenants: (d.tenants || []).map(x => ({ id: x.id, title: x.contactDetails?.title || '', forename: x.contactDetails?.forename, surname: x.contactDetails?.surname, email: x.email, phone: x.contactDetails?.phone || '', needsGuarantor: x.needsGuarantor })) };
  });
  const set = (k, x) => setV(o => ({ ...o, [k]: x, ...(adding && ['rentAmount', 'rentFrequency'].includes(k) && { deposit: follow(o.deposit, maxDeposit(perMonth(o)), maxDeposit(perMonth({ ...o, [k]: x }))) }) }));
  const external = adding && preset?.type === 'EXTERNAL'; // a tenancy arranged elsewhere: only what is needed to keep it here
  const fields = TENANCY_FIELDS.filter(x => (!x.show || x.show(v, tenancy)) && (!external || ['startDate', 'rentFrequency', 'rentAmount'].includes(x.name))).map(x => (x.name === 'depositProvider' ? { ...x, options: [...new Set([...DEPOSIT_SCHEMES, row?.detail?.deposit?.provider].filter(Boolean))].map(k => [k, k]) } : x));
  const has = k => fields.some(x => x.name === k);
  const setT = (i, k, x) => setV(o => ({ ...o, tenants: o.tenants.map((t, j) => (j === i ? { ...t, [k]: x } : t)) }));
  const submit = async e => {
    e.preventDefault(); setErr(''); setBusy(true);
    const { standingOrderReference: ref, administrator, ...rest } = v, body = { ...rest, ...(ref && { standingOrderReference: ref }), ...(v.depositType === 'NONE' && { deposit: 0 }), propertyId: +v.propertyId, stage: +v.stage, endDate: (has('endDate') && v.endDate) || null, tenancyEndDate: (has('tenancyEndDate') && v.tenancyEndDate) || null, ...(adding && { addedBy: +(v.addedBy ?? staff.me) || null }) };
    if (mode === 'edit' && row.tenancy.stage === 4 && body.stage === 3) delete body.stage; // both show as "Referencing"
    try {
      const saved = await api(adding ? '/tenancies' : `/tenancies/${row.id}`, { method: adding ? 'POST' : 'PUT', body });
      if (adding && administrator) await api(`/tenancies/${saved.id}/staff`, { method: 'PUT', body: { administrator: +administrator } });
      await done(mode, saved);
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <Modal wide title={mode === 'edit' ? 'Edit tenancy' : external ? 'Add external tenancy' : 'Add new tenancy'} onClose={close}>
      {!props || (adding && !staff) ? <p>Loading…</p> : <form className="form" onSubmit={submit}>
        <div className="form-grid">
          <div className="wide"><FormField f={{ ...PROPERTY, options: props.filter(p => !p.archived || p.id === +v.propertyId).map(p => [p.id, p.label]) }} value={v.propertyId} set={x => set('propertyId', x)} /></div>
          {fields.map(x => <FormField key={x.name} f={x} value={v[x.name]} set={y => set(x.name, y)} />)}
          {adding && <FormField f={f('addedBy', 'Added by', 'select', { ...req, options: staff.agents.map(a => [a.id, a.label]) })} value={v.addedBy ?? staff.me} set={y => set('addedBy', y)} />}
          {adding && !external && perMonth(v) > 0 && v.depositType !== 'NONE' && <p className="muted wide" style={{ margin: 0 }}>The deposit is filled in as {depositWeeks(perMonth(v))} weeks' rent (£{maxDeposit(perMonth(v)).toFixed(2)}), the most the law allows. You can change it.</p>}
        </div>
        {!external && <details className="more-terms"><summary>Agreement, bills and special conditions</summary>
          <div className="form-grid">{MORE_FIELDS.filter(x => !x.show || x.show(v)).map(x => <FormField key={x.name} f={{ ...x, ...(adding && x.name === 'countersigner' && { options: [['', 'As set on the landlord’s page'], ...x.options] }), ...(x.name === 'standingOrderReference' && row?.detail?.main?.standingOrderReference && { label: `Payment reference (now ${row.detail.main.standingOrderReference}; empty = no change)` }) }} value={v[x.name]} set={y => set(x.name, y)} />)}
            {adding && <FormField f={f('administrator', 'Who will manage the tenancy?', 'select', { options: [['', 'Same as “Added by”'], ...staff.agents.map(a => [a.id, a.label])] })} value={v.administrator} set={y => set('administrator', y)} />}</div>
          <ClauseList label="Additional clauses" help="Written into the tenancy agreement." add="Add a clause" value={v.clauses} set={x => set('clauses', x)} />
          <ClauseList label="Special conditions" help="Shown to the landlord in the offer notice, for example that the carpets are replaced before the tenants move in." add="Add a special condition" plain value={v.specialConditions} set={x => set('specialConditions', x)} />
        </details>}
        <h3 style={{ margin: 0 }}>Tenants</h3>
        <p className="muted" style={{ margin: 0 }}>{external ? 'Optional. ' : ''}Tenants sign in with the email you enter here. {external ? 'Nothing is sent to them.' : adding ? 'Nothing is sent yet: on the next page you check the details, then contact them.' : 'To email them, use “Contact tenants” on the tenancy page.'}</p>
        {v.tenants.map((t, i) => (
          <div className="tenant-row" key={t.id ?? 'n' + t.key}>
            {TENANT_FIELDS.map(x => <FormField key={x.name} f={x} value={t[x.name]} set={y => setT(i, x.name, y)} />)}
            <div className="full"><FormField f={f('email', 'Email', 'email', req)} value={t.email} set={y => setT(i, 'email', y)} /></div>
            <div className="full"><FormField f={f('phone', 'Phone')} value={t.phone} set={y => setT(i, 'phone', y)} /></div>
            <div className="foot"><FormField f={f('needsGuarantor', 'Needs a guarantor', 'checkbox')} value={t.needsGuarantor} set={y => setT(i, 'needsGuarantor', y)} />
              <button type="button" className="btn ghost sm" onClick={() => set('tenants', v.tenants.filter((_, j) => j !== i))}>Remove tenant</button></div>
          </div>
        ))}
        <div><button type="button" className="btn outline" onClick={() => set('tenants', [...v.tenants, { key: Date.now() }])}>Add tenant</button></div>
        {err && <p className="error" role="alert">{err}</p>}
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : mode === 'edit' ? 'Save changes' : 'Create tenancy'}</Button>
      </form>}
    </Modal>
  );
}
