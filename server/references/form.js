// The reference form in the tenant portal
import { db } from '../core/db.js';
import { today } from '../core/format.js';
import { fail, tx } from '../core/http.js';
import { validDate } from '../core/validate.js';
import { notifyAgency, tenancyPage } from '../email/notify.js';
import { storeFile } from '../records/files.js';
import { EMPLOYMENT } from '../tenancies/apply.js';
import { addFeed, keepable, referencesOf, save, text } from './store.js';

export const HOUSING = ['Renting', 'Living with family or friends', 'Own home', 'Other'],
  FILE_TYPES = { id: 'Photo ID', income: 'Proof of income', address: 'Proof of address', other: 'Other' };
const MORE = {
  nationality: 'Nationality',
  nationalInsurance: 'National Insurance number',
  previousAddresses: 'Previous addresses',
  position: 'Job title',
  contractType: 'Contract',
  adverseCreditDetails: 'Debt details',
  emergencyName: 'Emergency contact',
  emergencyRelationship: 'Relationship',
  emergencyPhone: 'Emergency phone',
};

function answers(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) fail(400, 'invalid request body');
  const dateOfBirth = (validDate(b.dateOfBirth, 'Date of birth') || fail(400, 'Date of birth is required')).slice(
      0,
      10,
    ),
    adult = `${+today().slice(0, 4) - 18}${today().slice(4)}`;
  if (dateOfBirth > adult || dateOfBirth < '1900')
    fail(400, 'You need to be 18 or older to be a tenant. Check your date of birth');
  if (!HOUSING.includes(b.housing)) fail(400, 'Choose how you live now');
  if (!EMPLOYMENT.includes(b.employment)) fail(400, 'Choose your work situation');
  const income = Number(text(b.yearlyIncome, 'Yearly income'));
  if (!(income >= 0 && income <= 1e8)) fail(400, 'Yearly income must be a number');
  if (b.consent !== true) fail(400, 'Please confirm that your agent may check these details');
  const renting = b.housing === 'Renting',
    employed = b.employment === 'Employed';
  return {
    dateOfBirth,
    currentAddress: text(b.currentAddress, 'Current address', { max: 400 }),
    housing: b.housing,
    landlordName: renting ? text(b.landlordName, "Your current landlord or agent's name") : '',
    landlordContact: renting ? text(b.landlordContact, "Your current landlord or agent's email or phone") : '',
    employment: b.employment,
    yearlyIncome: Math.round(income),
    employerName: employed ? text(b.employerName, 'Employer') : '',
    employerContact: employed ? text(b.employerContact, "Your employer's email or phone") : '',
    shareCode: text(b.shareCode, 'Share code', { required: false, max: 20 }),
    adverseCredit: b.adverseCredit === true,
    notes: text(b.notes, 'Notes', { required: false, max: 2000 }),
    consent: true,
    ...Object.fromEntries(
      Object.entries(MORE).map(([k, label]) => [k, text(b[k], label, { required: false, max: 1000 })]),
    ),
    movedIn: (validDate(b.movedIn, 'Date you moved in') || '').slice(0, 10),
    employedSince: employed ? (validDate(b.employedSince, 'Date you started work') || '').slice(0, 10) : '',
    savings:
      b.savings === '' || b.savings == null
        ? null
        : Math.round(Number(text(b.savings, 'Savings'))) >= 0
          ? Math.round(Number(b.savings))
          : fail(400, 'Savings must be a number'),
  };
}

// Tenant: open while the tenancy is being set up and until the form is sent
export function tenantReferences(r, { row, reply }) {
  const open = req => {
    const t = row(req) || fail(404, 'tenancy not found'),
      x = referencesOf(req.tid);
    if (t.tenancy.stage > 4) fail(409, 'References for this tenancy are closed');
    if (x.submittedAt) fail(409, 'You have already sent this form');
    return [t, x];
  };
  r.post(
    '/references',
    tx(req => {
      const [t, x] = open(req),
        a = answers(req.body);
      if (!(x.files || []).some(f => f.type === 'id')) fail(400, 'Add a photo of your passport or other ID');
      save(req.tid, { ...keepable(x), files: x.files, answers: a, submittedAt: new Date().toISOString() });
      addFeed(req.tid, req.user.name, 'Sent the reference form');
      notifyAgency(
        'A reference form is ready to check',
        `${req.user.name} sent their reference form for ${[t.property.address.address1, t.property.address.postcode].filter(Boolean).join(', ')}.`,
        tenancyPage(t.id),
      );
      return reply(req);
    }),
  );
  r.post(
    '/references/files',
    tx(req => {
      const [t, x] = open(req),
        b = req.body || {};
      if (!Object.hasOwn(FILE_TYPES, b.type)) fail(400, 'Choose what this file is');
      if (!b.fileName || !b.data) fail(400, 'File is required');
      if ((x.files || []).length >= 10) fail(400, 'You can add up to 10 files');
      const f = storeFile(b, { tenancyId: t.id });
      save(req.tid, { ...x, files: [...(x.files || []), { type: b.type, fileId: f.fileId, fileName: f.fileName }] });
      return reply(req);
    }),
  );
  r.delete(
    '/references/files/:id',
    tx(req => {
      const [t, x] = open(req),
        f = (x.files || []).find(f => String(f.fileId) === req.params.id) || fail(404, 'not found');
      db.prepare('DELETE FROM files WHERE id = ? AND tenancy_id = ?').run(f.fileId, t.id);
      save(req.tid, { ...x, files: x.files.filter(y => y !== f) });
      return reply(req);
    }),
  );
}
