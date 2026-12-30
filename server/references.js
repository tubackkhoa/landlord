// The reference form that a tenant fills in after their application (kv tenant_state:<tenant id>.references). The agent reads it,
// checks it outside this site, and passes it or sends it back. Only the tenant's agency can open the files that belong to it.
import { db, repo } from './db.js';
import { fail, storeFile, tx, validDate } from './crud.js';
import { today } from './lifecycle.js';
import { notifyAgency, tenancyPage } from './notify.js';
import { EMPLOYMENT } from './apply.js';

export const HOUSING = ['Renting', 'Living with family or friends', 'Own home', 'Other'], FILE_TYPES = { id: 'Photo ID', income: 'Proof of income', address: 'Proof of address', other: 'Other' };
const stateOf = id => repo.kvGet(`tenant_state:${id}`) || {};
const referencesOf = id => stateOf(id).references || {};
const save = (id, references) => repo.kvSet(`tenant_state:${id}`, { ...stateOf(id), references });
const text = (v, label, { required = true, max = 200 } = {}) => {
  if (v != null && typeof v !== 'string' && typeof v !== 'number') fail(400, `${label} is not valid`);
  const s = String(v ?? '').trim(); if (required && !s) fail(400, `${label} is required`); return s.length > max ? fail(400, `${label} is too long`) : s;
};
function answers(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) fail(400, 'invalid request body');
  const dateOfBirth = (validDate(b.dateOfBirth, 'Date of birth') || fail(400, 'Date of birth is required')).slice(0, 10), adult = `${+today().slice(0, 4) - 18}${today().slice(4)}`;
  if (dateOfBirth > adult || dateOfBirth < '1900') fail(400, 'You need to be 18 or older to be a tenant. Check your date of birth');
  if (!HOUSING.includes(b.housing)) fail(400, 'Choose how you live now'); if (!EMPLOYMENT.includes(b.employment)) fail(400, 'Choose your work situation');
  const income = Number(text(b.yearlyIncome, 'Yearly income')); if (!(income >= 0 && income <= 1e8)) fail(400, 'Yearly income must be a number');
  if (b.consent !== true) fail(400, 'Please confirm that your agent may check these details');
  const renting = b.housing === 'Renting', employed = b.employment === 'Employed';
  return {
    dateOfBirth, currentAddress: text(b.currentAddress, 'Current address', { max: 400 }), housing: b.housing,
    landlordName: renting ? text(b.landlordName, "Your current landlord or agent's name") : '', landlordContact: renting ? text(b.landlordContact, "Your current landlord or agent's email or phone") : '',
    employment: b.employment, yearlyIncome: Math.round(income), employerName: employed ? text(b.employerName, 'Employer') : '', employerContact: employed ? text(b.employerContact, "Your employer's email or phone") : '',
    shareCode: text(b.shareCode, 'Share code', { required: false, max: 20 }), adverseCredit: b.adverseCredit === true, notes: text(b.notes, 'Notes', { required: false, max: 2000 }), consent: true,
  };
}

// Tenant: open while the tenancy is being set up and until the form is sent
export function tenantReferences(r, { row, reply }) {
  const open = req => { const t = row(req) || fail(404, 'tenancy not found'), x = referencesOf(req.tid); if (t.tenancy.stage > 4) fail(409, 'References for this tenancy are closed'); if (x.submittedAt) fail(409, 'You have already sent this form'); return [t, x]; };
  r.post('/references', tx(req => {
    const [t, x] = open(req), a = answers(req.body); if (!(x.files || []).some(f => f.type === 'id')) fail(400, 'Add a photo of your passport or other ID');
    save(req.tid, { files: x.files, answers: a, submittedAt: new Date().toISOString() });
    notifyAgency('A reference form is ready to check', `${req.user.name} sent their reference form for ${[t.property.address.address1, t.property.address.postcode].filter(Boolean).join(', ')}.`, tenancyPage(t.id)); return reply(req);
  }));
  r.post('/references/files', tx(req => {
    const [t, x] = open(req), b = req.body || {}; if (!Object.hasOwn(FILE_TYPES, b.type)) fail(400, 'Choose what this file is'); if (!b.fileName || !b.data) fail(400, 'File is required');
    if ((x.files || []).length >= 10) fail(400, 'You can add up to 10 files');
    const f = storeFile(b, { tenancyId: t.id }); save(req.tid, { ...x, files: [...(x.files || []), { type: b.type, fileId: f.fileId, fileName: f.fileName }] }); return reply(req);
  }));
  r.delete('/references/files/:id', tx(req => {
    const [t, x] = open(req), f = (x.files || []).find(f => String(f.fileId) === req.params.id) || fail(404, 'not found');
    db.prepare('DELETE FROM files WHERE id = ? AND tenancy_id = ?').run(f.fileId, t.id); save(req.tid, { ...x, files: x.files.filter(y => y !== f) }); return reply(req);
  }));
}

// Agent: pass, or send back with a note so the tenant can change it
export function decideReferences(tenantId, b, by) {
  const x = referencesOf(tenantId); if (!x.submittedAt) fail(409, 'This tenant has not sent the form yet'); const at = new Date().toISOString();
  if (b?.result === 'passed') return save(tenantId, { ...x, passedAt: at, passedBy: by });
  if (b?.result !== 'returned') fail(400, 'result must be passed or returned');
  const note = text(b.note, 'What the tenant should change', { max: 1000 }); save(tenantId, { files: x.files, answers: x.answers, note });
}
