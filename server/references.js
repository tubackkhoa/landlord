// The reference form that a tenant fills in after their application (kv tenant_state:<tenant id>.references). The agent reads it,
// checks it outside this site, and passes it or sends it back. Only the tenant's agency can open the files that belong to it.
import { db, repo } from './db.js';
import { fail, isEmail, newToken, storeFile, transaction, tx, update, validDate } from './crud.js';
import { today } from './lifecycle.js';
import { notifyAgency, tenancyPage } from './notify.js';
import { EMPLOYMENT } from './apply.js';
import { affordable } from '../src/lib/tenancy.js';
import { gmailStatus, sendGmail } from './gmail.js';
import { guarantorMessage, refereeMessage, reportMessage, sendAndKeep } from './mail.js';
import { note } from './journal.js';
import { pdf, placeOf, sendPdf } from './letters.js';
import { sharesOf, tenancyOf, tenantOf } from './tenancy-people.js';

export const HOUSING = ['Renting', 'Living with family or friends', 'Own home', 'Other'], FILE_TYPES = { id: 'Photo ID', income: 'Proof of income', address: 'Proof of address', other: 'Other' };
const stateOf = id => repo.kvGet(`tenant_state:${id}`) || {};
const referencesOf = id => stateOf(id).references || {};
const save = (id, references) => repo.kvSet(`tenant_state:${id}`, { ...stateOf(id), references });
const text = (v, label, { required = true, max = 200 } = {}) => {
  if (v != null && typeof v !== 'string' && typeof v !== 'number') fail(400, `${label} is not valid`);
  const s = String(v ?? '').trim(); if (required && !s) fail(400, `${label} is required`); return s.length > max ? fail(400, `${label} is too long`) : s;
};
const MORE = { nationality: 'Nationality', nationalInsurance: 'National Insurance number', previousAddresses: 'Previous addresses', position: 'Job title', contractType: 'Contract', adverseCreditDetails: 'Debt details', emergencyName: 'Emergency contact', emergencyRelationship: 'Relationship', emergencyPhone: 'Emergency phone' };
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
    ...Object.fromEntries(Object.entries(MORE).map(([k, label]) => [k, text(b[k], label, { required: false, max: 1000 })])), movedIn: (validDate(b.movedIn, 'Date you moved in') || '').slice(0, 10), employedSince: employed ? (validDate(b.employedSince, 'Date you started work') || '').slice(0, 10) : '',
    savings: b.savings === '' || b.savings == null ? null : Math.round(Number(text(b.savings, 'Savings'))) >= 0 ? Math.round(Number(b.savings)) : fail(400, 'Savings must be a number'),
  };
}

// Tenant: open while the tenancy is being set up and until the form is sent
export function tenantReferences(r, { row, reply }) {
  const open = req => { const t = row(req) || fail(404, 'tenancy not found'), x = referencesOf(req.tid); if (t.tenancy.stage > 4) fail(409, 'References for this tenancy are closed'); if (x.submittedAt) fail(409, 'You have already sent this form'); return [t, x]; };
  r.post('/references', tx(req => {
    const [t, x] = open(req), a = answers(req.body); if (!(x.files || []).some(f => f.type === 'id')) fail(400, 'Add a photo of your passport or other ID');
    save(req.tid, { ...keepable(x), files: x.files, answers: a, submittedAt: new Date().toISOString() }); addFeed(req.tid, req.user.name, 'Sent the reference form');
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

// What stays when a form is sent back or sent again
const keepable = x => ({ checks: x.checks, feed: x.feed, referees: x.referees });
const addFeed = (id, by, words) => { const x = referencesOf(id); save(id, { ...x, feed: [...(x.feed || []), { at: new Date().toISOString(), by, text: words }] }); };

// ---- Agent: check each part, then accept, reject or send back with a note ----
export const SECTIONS = { id: 'ID check', credit: 'Credit check', residential: 'Residential check', income: 'Income check' }, RESULTS = ['passed', 'attention', 'failed'];
export function decideReferences(tenantId, b, by) {
  const x = referencesOf(tenantId), at = new Date().toISOString(), decided = x.passedAt || x.rejectedAt;
  if (b?.result === 'reopened') { if (!decided) fail(409, 'There is no decision to take back'); const { passedAt, passedBy, rejectedAt, rejectedBy, ...rest } = x; save(tenantId, rest); return addFeed(tenantId, by, 'Reopened the references'); }
  if (!x.submittedAt) fail(409, 'This tenant has not sent the form yet'); if (decided) fail(409, 'These references are already decided. Reopen them first');
  if (b?.result === 'passed') { save(tenantId, { ...x, passedAt: at, passedBy: by }); return addFeed(tenantId, by, 'Accepted the applicant'); }
  if (b?.result === 'rejected') { save(tenantId, { ...x, rejectedAt: at, rejectedBy: by }); return addFeed(tenantId, by, 'Rejected the applicant'); }
  if (b?.result !== 'returned') fail(400, 'result must be passed, rejected, returned or reopened');
  const note = text(b.note, 'What the tenant should change', { max: 1000 }); save(tenantId, { ...keepable(x), files: x.files, answers: x.answers, note }); addFeed(tenantId, by, `Sent the form back: ${note}`);
}

// The tenant's landlord and employer answer a short form behind a long random link (like apply.js). It can be sent once
const REFEREES = {
  landlord: { name: 'landlordName', contact: 'landlordContact', ask: [['lived', 'Did this person live at the address?', 'yesno'], ['from', 'Moved in', 'date'], ['until', 'Moved out, or will move out', 'date', false], ['rent', 'Monthly rent (£)', 'number'], ['late', 'Was the rent ever late?', 'yesno'], ['damage', 'Damage or deductions from the deposit', 'text', false], ['condition', 'Was the home kept in good condition?', 'yesno'], ['again', 'Would you rent to them again?', 'yesno'], ['notes', 'Anything else', 'text', false]] },
  employer: { name: 'employerName', contact: 'employerContact', ask: [['employed', 'Does this person work for you?', 'yesno'], ['position', 'Their job title', 'text'], ['contract', 'Contract', ['Permanent', 'Fixed term', 'Zero hours', 'Other']], ['basis', 'Hours', ['Full-time', 'Part-time']], ['since', 'Started on', 'date'], ['income', 'Yearly income before tax (£)', 'number'], ['bonus', 'Guaranteed overtime or bonus a year (£)', 'number', false], ['notes', 'Anything else', 'text', false]] },
};
const people = t => t.detail?.tenants || [];
const byToken = token => {
  if (!/^[\w-]{32}$/.test(token)) fail(404, 'This form no longer exists');
  for (const { key, data } of db.prepare("SELECT key, data FROM kv WHERE key LIKE 'tenant#_state:%' ESCAPE '#' AND data LIKE ?").all(`%${token}%`)) {
    const x = JSON.parse(data).references || {}, kind = Object.keys(x.referees || {}).find(k => x.referees[k].token === token), tenantId = +key.split(':')[1]; if (!kind) continue;
    const t = repo.all('tenancies').find(t => people(t).some(p => p.id === tenantId)); if (t && !x.passedAt && !x.rejectedAt) return { tenantId, kind, referee: x.referees[kind], tenant: people(t).find(p => p.id === tenantId), answers: x.answers || {}, t };
  }
  return fail(404, 'This form no longer exists. The agency may already have finished its checks.');
};
const setReferee = (id, kind, patch) => { const x = referencesOf(id); save(id, { ...x, referees: { ...x.referees, [kind]: { ...x.referees?.[kind], ...patch } } }); };
export function refereeForm(app) { // public
  const view = x => ({ kind: x.kind, agency: repo.kvGet('company')?.name, tenant: x.tenant.contactDetails?.fullname, address: x.kind === 'landlord' ? x.answers.currentAddress || '' : '', name: x.referee.name, complete: !!x.referee.completedAt, ask: REFEREES[x.kind].ask });
  app.get('/api/referee/:token', (req, res) => res.json(view(byToken(req.params.token))));
  app.post('/api/referee/:token', tx(req => {
    const x = byToken(req.params.token), b = req.body && typeof req.body === 'object' ? req.body : {}; if (x.referee.completedAt) fail(409, 'You have already sent this form');
    const out = Object.fromEntries(REFEREES[x.kind].ask.map(([k, label, type, required = true]) => {
      const v = text(b[k], label, { required, max: 2000 }); if (!v) return [k, ''];
      if (type === 'yesno' && !['Yes', 'No'].includes(v)) fail(400, `${label}: choose yes or no`); if (Array.isArray(type) && !type.includes(v)) fail(400, `${label}: choose one of the answers`);
      if (type === 'number' && !(Number(v) >= 0 && Number(v) <= 1e8)) fail(400, `${label} must be a number`); return [k, type === 'date' ? validDate(v, label).slice(0, 10) : v];
    }));
    setReferee(x.tenantId, x.kind, { answers: out, filledInBy: text(b.name, 'Your name'), completedAt: new Date().toISOString() }); addFeed(x.tenantId, text(b.name, 'Your name'), `Sent the ${x.kind} reference`);
    notifyAgency('A reference has arrived', `The ${x.kind} of ${x.tenant.contactDetails?.fullname} filled in the reference form.`, tenancyPage(x.t.id)); return { ok: true };
  }));
}

const yes = v => (v ? 'Yes' : 'No');
// What the landlord may read: the outcome of each part, not the ID, bank papers or contact details
export function reportText(t) {
  return people(t).map(p => {
    const x = referencesOf(p.id), a = x.answers || {}, l = x.referees?.landlord?.answers, e = x.referees?.employer?.answers, share = sharesOf(t)[p.id];
    return [`# ${p.contactDetails?.fullname}`, `Decision: ${x.passedAt ? 'accepted' : x.rejectedAt ? 'not accepted' : 'not decided yet'}`, ...Object.entries(SECTIONS).map(([k, label]) => `- ${label}: ${{ passed: 'passed', attention: 'needs attention', failed: 'failed' }[x.checks?.[k]?.result] || 'not recorded'}`),
      ...(a.yearlyIncome != null ? [`Work: ${a.employment}. Declared yearly income £${a.yearlyIncome.toLocaleString('en-GB')}, enough for £${affordable(a.yearlyIncome).toLocaleString('en-GB')} a month. Their share of the rent is £${share.toLocaleString('en-GB')}.`, `Declared debt judgments in the last 6 years: ${yes(a.adverseCredit).toLowerCase()}`] : ['The reference form has not been sent yet.']),
      ...(l ? [`Current landlord: rent paid late: ${l.late.toLowerCase()}. Would rent to them again: ${l.again.toLowerCase()}.`] : []), ...(e ? [`Employer: works there: ${e.employed.toLowerCase()}. ${e.contract}, ${e.basis.toLowerCase()}.`] : []),
      ...(p.guarantor?.name ? [`Guarantor: ${p.guarantor.name}`] : [])].join('\n');
  }).join('\n') + '\n# About this report\nThe agency recorded these results from the applicants, their landlords and employers. A result is not a guarantee.';
}
export const reportPdf = t => pdf(`Reference report: ${placeOf(t)}`, reportText(t), { footer: placeOf(t) });
export const reportFor = t => { const r = t.detail?.report; return r?.sentAt ? { id: t.id, address: placeOf(t), sentAt: r.sentAt, signOff: r.signOff, version: r.version, approvedAt: r.approvedAt || null, approvedBy: r.approvedBy || null } : fail(404, 'not found'); };
export const reportWaits = t => !!t.detail?.report?.signOff && !t.detail.report.approvedAt && t.tenancy.stage <= 4;
export function approveReport(t, b, user) {
  const r = reportFor(t); if (r.approvedAt) fail(409, 'You have already approved this report'); if (!r.signOff) fail(409, 'This report does not need an approval'); if (b?.version !== r.version) fail(409, 'Your agent has sent a newer report. Reload the page to read it');
  repo.update('tenancies', t.id, { detail: { ...t.detail, report: { ...t.detail.report, approvedAt: new Date().toISOString(), approvedBy: user.name } } }); note(t.id, user, 'The landlord approved the reference report');
  notifyAgency('The landlord approved the tenants', `${user.name} approved the reference report for ${placeOf(t)}.`, tenancyPage(t.id)); return reportFor(repo.get('tenancies', t.id));
}

export function referenceRoutes(app) {
  const at = '/api/tenancies/:id/tenants/:tid/references';
  app.post(at, tx(req => { const t = tenancyOf(req), x = tenantOf(req, t); decideReferences(x.id, req.body, req.user.name); note(t.id, req.user, `References of ${x.contactDetails?.fullname}: ${req.body.result}`); return { ok: true }; }));
  app.put(`${at}/checks/:section`, tx(req => {
    const x = tenantOf(req, tenancyOf(req)), r = referencesOf(x.id), { section } = req.params, { result } = req.body || {}; if (!Object.hasOwn(SECTIONS, section)) fail(404, 'not found'); if (result != null && !RESULTS.includes(result)) fail(400, 'Choose a result'); if (r.passedAt || r.rejectedAt) fail(409, 'These references are already decided. Reopen them first');
    save(x.id, { ...r, checks: { ...r.checks, [section]: result ? { result, note: text(req.body.note, 'Note', { required: false, max: 2000 }), at: new Date().toISOString(), by: req.user.name } : undefined } }); addFeed(x.id, req.user.name, `${SECTIONS[section]}: ${{ passed: 'passed', attention: 'needs attention', failed: 'failed' }[result] || 'cleared'}`); return { ok: true };
  }));
  app.post(`${at}/feed`, tx(req => { addFeed(tenantOf(req, tenancyOf(req)).id, req.user.name, text(req.body?.text, 'Information', { max: 2000 })); return { ok: true }; }));
  app.post(`${at}/guarantor`, async (req, res) => { // asks the tenant to suggest one
    const t = tenancyOf(req), x = tenantOf(req, t); if (x.guarantor?.name) fail(409, 'This tenant already has a guarantor'); if (t.tenancy.stage === 6) fail(409, 'This tenancy is complete'); if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    const out = await sendAndKeep(t.id, req.user, { tenantId: x.id }, 'Guarantor requested', guarantorMessage(t, x)); if (out.status !== 'sent') fail(502, `The email could not be sent: ${out.error}`);
    transaction(() => { const now = repo.get('tenancies', t.id); if (!now) return; update('tenancies', t.id, { tenants: people(now).map(p => ({ id: p.id, ...(p.id === x.id && { needsGuarantor: true }) })) }, { user: req.user }); addFeed(x.id, req.user.name, 'Asked for a guarantor'); }); res.json({ sentTo: x.email });
  });
  app.post(`${at}/referee`, async (req, res) => { // { kind, email? }: asks the landlord or employer to fill in their form
    const t = tenancyOf(req), x = tenantOf(req, t), r = referencesOf(x.id), kind = req.body?.kind, spec = Object.hasOwn(REFEREES, kind) ? REFEREES[kind] : fail(400, 'Choose the landlord or the employer');
    if (!r.submittedAt) fail(409, 'This tenant has not sent the form yet'); if (r.passedAt || r.rejectedAt) fail(409, 'These references are already decided. Reopen them first'); if (r.referees?.[kind]?.completedAt) fail(409, 'This reference has already arrived');
    const to = text(req.body.email || r.referees?.[kind]?.email || r.answers[spec.contact], 'Email', { required: false }); if (!isEmail(to)) fail(400, `Enter the email of the ${kind}`); if (to.toLowerCase() === (x.email || '').toLowerCase()) fail(400, 'That is the email of the tenant'); if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    const token = r.referees?.[kind]?.token || newToken(), name = r.answers[spec.name] || `The ${kind}`; transaction(() => setReferee(x.id, kind, { token, email: to, name })); // first, so the link works when the email arrives
    const out = await sendGmail(refereeMessage(kind, { to, name }, x, r.answers, token)); if (out.status !== 'sent') fail(502, `The email could not be sent: ${out.error}`);
    transaction(() => { setReferee(x.id, kind, { sentAt: new Date().toISOString() }); addFeed(x.id, req.user.name, `Asked the ${kind} (${to}) for a reference`); }); res.json({ sentTo: to });
  });
  app.get('/api/tenancies/:id/reference-report', async (req, res) => sendPdf(res, 'reference-report', await reportPdf(tenancyOf(req))));
  app.post('/api/tenancies/:id/reference-report', async (req, res) => { // { signOff }: emails it to the landlord
    const t = tenancyOf(req), signOff = req.body?.signOff === true, to = repo.getMany('landlords', repo.get('properties', t.property.id)?.landlordIds).filter(l => isEmail(l.email)); if (!people(t).some(p => referencesOf(p.id).submittedAt)) fail(409, 'No tenant has sent their reference form yet');
    if (!to.length) fail(409, 'The landlord of this property has no email address'); if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    const content = await reportPdf(t), results = []; for (const l of to) results.push(await sendAndKeep(t.id, req.user, { landlordId: l.id }, 'Reference report', reportMessage(t, l, { fileName: 'Reference report.pdf', mime: 'application/pdf', content }, signOff)));
    if (results.some(r => r.status === 'sent')) transaction(() => { const now = repo.get('tenancies', t.id); if (!now) return; repo.update('tenancies', t.id, { detail: { ...now.detail, report: { ...storeFile({ fileName: 'Reference report.pdf', data: content.toString('base64') }, { tenancyId: t.id }), signOff, sentAt: new Date().toISOString(), version: (now.detail.report?.version || 0) + 1 } } }); note(t.id, req.user, 'Sent the reference report to the landlord'); });
    res.json({ results: results.map(({ html, text, ...r }) => r) });
  });
}
