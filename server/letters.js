// Letters written from a template: the tenancy agreement, the landlord's offer notice and the reference report, as PDF.
// A template is plain text (kv letter_templates): "# " starts a heading, "- " a list item, {{field}} is filled in from the tenancy.
// A line is left out when all the fields on it are empty.
import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import { repo } from './db.js';
import { fail, storeFile, tx } from './crud.js';
import { agentSigns, agreementOf, canSignNow, hasSignature, moveOn } from './lifecycle.js';
import { AGREEMENT, OFFER } from './letter-defaults.js';
import { FREQUENCY } from '../src/lib/tenancy.js';
import { note } from './journal.js';

const KINDS = { agreement: 'Tenancy agreement', offer: 'Offer notice' }, DEFAULTS = { agreement: AGREEMENT, offer: OFFER };
const saved = () => repo.kvGet('letter_templates') || {};
export const templateOf = kind => ({ kind, name: KINDS[kind], text: DEFAULTS[kind], ...saved()[kind], approved: !!saved()[kind] });

const pounds = n => '£' + (+n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = d => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
const join = (...a) => a.flat().map(x => (x == null ? '' : String(x).trim())).filter(Boolean).join(', ');
export const placeOf = t => join(['address1', 'address2', 'city', 'postcode'].map(k => t.property.address[k]));
export const rentOf = t => { const m = t.detail?.main || {}, own = m.rentDetails?.amount?.amount; return { frequency: FREQUENCY[m.rentDetails?.paymentFrequency] ? m.rentDetails.paymentFrequency : 'every-calendar-month', amount: (own ?? m.monthlyRentalAmount?.amount ?? 0) / 100, monthly: (m.monthlyRentalAmount?.amount ?? 0) / 100 }; };

export function fieldsOf(t) {
  const c = repo.kvGet('company') || {}, d = t.detail || {}, m = d.main || {}, dep = d.deposit || {}, p = repo.get('properties', t.property.id), landlords = repo.getMany('landlords', p?.landlordIds), rent = rentOf(t), terms = m.terms || {};
  const s48 = landlords[0]?.detail?.section48Address, home = landlords[0]?.address, notices = s48?.address1 ? s48 : home, letOnly = p?.serviceLevel === 'LET', bank = letOnly ? landlords[0]?.detail?.bankAccount : c.bankAccount;
  const list = a => (a || []).map(x => `- ${[x.title, x.description].filter(Boolean).join(': ')}`).join('\n');
  return {
    agency: c.name, agency_address: join(['line1', 'line2', 'line3', 'postcode'].map(k => c.address?.[k])), agency_phone: c.phone, agency_email: c.tenancyContactEmail || c.email,
    landlords: join(landlords.map(l => l.companyName || l.name)), landlord_address: join(['address1', 'address2', 'city', 'postcode'].map(k => notices?.[k])),
    tenants: join((d.tenants || []).map(x => x.contactDetails?.fullname)), occupiers: join(m.occupiers || []), property: placeOf(t), start_date: day(t.tenancy.startDate), end_date: day(t.tenancy.endDate),
    rent: pounds(rent.amount), rent_frequency: FREQUENCY[rent.frequency].toLowerCase(), rent_day: m.rentDetails?.dayOfMonth || '', first_payment: terms.firstPayment > 0 ? pounds(terms.firstPayment) : '', first_payment_date: day(terms.firstPaymentDate),
    deposit: dep.amount > 0 ? pounds(dep.amount) : '', deposit_scheme: dep.amount > 0 ? dep.provider || '' : '', deposit_holder: dep.amount > 0 ? (dep.holder || 'Agent').toLowerCase() : '', holding_deposit: m.holdingDepositTotalAmount?.amount > 0 ? pounds(m.holdingDepositTotalAmount.amount / 100) : '',
    bills: terms.billsManaged ? terms.billsNote || 'The landlord or agent pays the bills' : 'The tenant pays the bills for the property, including council tax', payment_reference: m.standingOrderReference || '',
    bank_details: bank?.accountNumber ? `${bank.accountName || ''}, account ${bank.accountNumber}, sort code ${bank.accountSortCode || ''}` : '',
    clauses: list(m.additionalClauses), special_conditions: list(m.specialConditions), signed_by: terms.countersigner === 'agent' ? `${c.name || 'The agent'}, for the landlord` : 'The landlord', today: day(new Date()),
  };
}
export function fill(text, f) {
  return text.split('\n').flatMap(line => {
    const keys = [...line.matchAll(/\{\{(\w+)\}\}/g)].map(x => x[1]); if (keys.length && keys.every(k => !f[k])) return [];
    return [line.replace(/\{\{(\w+)\}\}/g, (all, k) => (k in f ? f[k] || '-' : all))];
  }).join('\n');
}

// pdfkit's own fonts only know Western characters; the rest would come out as wrong letters
const plain = s => s.normalize('NFC').replace(/[^\n\x20-\x7e\xa0-\xff–—‘’“”•…€]/g, c => c.normalize('NFD').replace(/[^\x20-\x7e]/g, '') || '?');
export function pdf(title, text, { draft, footer } = {}) {
  return new Promise((ok, no) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 56, bottom: 64, left: 56, right: 56 }, bufferPages: true, info: { Title: plain(title) } }), out = [];
    doc.on('data', x => out.push(x)); doc.on('end', () => ok(Buffer.concat(out))); doc.on('error', no);
    doc.font('Helvetica-Bold').fontSize(18).text(plain(title)).moveDown(0.8);
    for (const line of plain(text).split('\n')) {
      if (line.startsWith('# ')) doc.moveDown(0.6).font('Helvetica-Bold').fontSize(12).text(line.slice(2)).moveDown(0.2);
      else if (line.startsWith('- ')) doc.font('Helvetica').fontSize(10.5).text(`•  ${line.slice(2)}`, { indent: 10, lineGap: 2 });
      else if (line.trim()) doc.font('Helvetica').fontSize(10.5).text(line, { lineGap: 2 }).moveDown(0.3);
    }
    const { count } = doc.bufferedPageRange();
    for (let i = 0; i < count; i++) {
      doc.switchToPage(i); doc.page.margins.bottom = 0;
      if (draft) doc.save().rotate(-50, { origin: [297, 421] }).font('Helvetica-Bold').fontSize(110).fillColor('#999', 0.18).text('DRAFT', 90, 370, { lineBreak: false }).restore();
      doc.fillColor('#666', 1).font('Helvetica').fontSize(8).text(plain(`${footer ? footer + '   ' : ''}Page ${i + 1} of ${count}`), 56, 800, { lineBreak: false });
    }
    doc.end();
  });
}
// Did something change after the agreement was written from the template?
const factsOf = t => { const { today, ...f } = fieldsOf(t); return crypto.createHash('sha256').update(fill(templateOf('agreement').text, f)).digest('hex'); };
export const letterState = t => { const a = agreementOf(t); return { ready: templateOf('agreement').approved, written: !!a?.written, changed: !!a?.written && !hasSignature(t) && a.facts !== factsOf(t) }; };
const titleOf = (kind, t) => `${KINDS[kind]}: ${placeOf(t)}`;
export const letterPdf = (kind, t, opt) => pdf(titleOf(kind, t), fill(templateOf(kind).text, fieldsOf(t)), { footer: placeOf(t), ...opt });

const when = d => (d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/London' }) : '');
// Who signed the agreement and when, to keep with it
const signatureText = t => {
  const owners = repo.getMany('landlords', repo.get('properties', t.property.id)?.landlordIds), a = agreementOf(t);
  return ['This page records the electronic signatures on the agreement below.', `Agreement: ${a?.fileName || '-'} (file ${a?.fileId ?? '-'}, added ${when(a?.addedAt)})`, `Property: ${placeOf(t)}`, '# Landlord',
    ...(agentSigns(t) ? [t.detail.agentSignature ? `- ${t.detail.agentSignature.name}, for the landlord: signed ${when(t.detail.agentSignature.at)}` : '- The agent, for the landlord: not signed yet'] : t.tenancy.landlords || []).map((l, i) => typeof l === 'string' ? l : `- ${l.signedName || owners[i]?.name || 'Landlord'}: ${l.signedAt ? `signed ${when(l.signedAt)}` : l.signed ? 'signed' : 'not signed yet'}`), '# Tenants',
    ...(t.detail?.tenants || []).map(x => `- ${x.signedName || x.contactDetails?.fullname}: ${x.signedAt ? `signed ${when(x.signedAt)}` : x.allSigned ? 'signed' : 'not signed yet'}`)].join('\n');
};

const tenancyOf = req => (/^\d{1,15}$/.test(req.params.id) && repo.get('tenancies', req.params.id)) || fail(404, 'not found');
export const sendPdf = (res, name, buffer) => { res.setHeader('content-type', 'application/pdf'); res.setHeader('content-disposition', `inline; filename="${name}.pdf"`); res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('cache-control', 'private, no-store'); res.send(buffer); };

export function letterRoutes(app) {
  app.get('/api/letter-templates', (req, res) => res.json(Object.keys(KINDS).map(templateOf)));
  app.put('/api/letter-templates/:kind', tx(req => {
    const { kind } = req.params; if (!Object.hasOwn(KINDS, kind)) fail(404, 'not found'); if (!req.user.isAdmin) fail(403, 'Only an agency admin can change the templates');
    const text = req.body?.text; if (typeof text !== 'string' || text.trim().length < 50) fail(400, 'The template is too short'); if (text.length > 60000) fail(400, 'The template is too long');
    const known = Object.keys(fieldsOf({ tenancy: {}, property: { id: 0, address: {} }, detail: {} })), wrong = [...text.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)].map(x => x[1]).filter(k => !known.includes(k)); if (wrong.length) fail(400, `Unknown field: ${wrong[0]}`);
    repo.kvSet('letter_templates', { ...saved(), [kind]: { text, savedAt: new Date().toISOString(), savedBy: req.user.name } }); return templateOf(kind);
  }));
  app.get('/api/tenancies/:id/letters/:kind', async (req, res) => {
    const t = tenancyOf(req), { kind } = req.params;
    if (kind === 'signatures') return sendPdf(res, 'signatures', await pdf('Signature record', signatureText(t), { footer: placeOf(t) }));
    if (!Object.hasOwn(KINDS, kind)) fail(404, 'not found'); sendPdf(res, kind, await letterPdf(kind, t, { draft: kind === 'agreement' || !t.detail?.offer?.sentAt }));
  });
  // Writes the agreement that everyone signs. An admin has to have read and saved the template first: the default text is only a start
  // An agent signs for the landlord, when the terms say so
  app.post('/api/tenancies/:id/countersign', tx(req => {
    const t = tenancyOf(req), norm = v => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase(); if (!agentSigns(t)) fail(409, 'The landlord signs this agreement'); if (!canSignNow(t)) fail(409, 'This agreement is not ready to be signed'); if (t.detail.agentSignature) fail(409, 'This agreement is already signed for the landlord');
    if (+req.body?.fileId !== agreementOf(t).fileId) fail(409, 'The agreement has changed. Reload the page to read it again'); if (norm(req.body.name) !== norm(req.user.name)) fail(400, 'Type your full name exactly as shown');
    repo.update('tenancies', t.id, { detail: { ...t.detail, agentSignature: { name: req.user.name, at: new Date().toISOString() } } }); note(t.id, req.user, 'Signed the agreement for the landlord'); moveOn(t.id); return { ok: true };
  }));
  app.post('/api/tenancies/:id/letters/agreement', async (req, res) => {
    const t = tenancyOf(req); if (!templateOf('agreement').approved) fail(409, 'First read and save the tenancy agreement template under Manage branch > Letter templates');
    if (t.tenancy.stage === 6) fail(409, 'This tenancy is already complete'); if (agreementOf(t) && hasSignature(t)) fail(409, 'People have already signed this agreement');
    if (!(t.detail?.tenants || []).length) fail(409, 'Add the tenants first'); if (!repo.get('properties', t.property.id)?.landlordIds?.length) fail(409, 'Add the landlord to the property first');
    const f = fieldsOf(t); for (const k of ['tenants', 'landlords', 'occupiers']) if (plain(f[k] || '').includes('?')) fail(409, 'A name has characters that the agreement cannot show. Write it in Western letters, as in the passport');
    const data = (await letterPdf('agreement', t)).toString('base64');
    tx(() => {
      const now = repo.get('tenancies', t.id) || fail(404, 'not found'); if (JSON.stringify(now) !== JSON.stringify(t)) fail(409, 'The tenancy was changed just now. Please try again');
      const file = { type: 'agreement', ...storeFile({ fileName: 'Tenancy agreement.pdf', data }, { tenancyId: t.id }), written: true, facts: factsOf(t), addedAt: new Date().toISOString(), addedBy: req.user.name };
      repo.update('tenancies', t.id, { detail: { ...now.detail, files: [...(now.detail.files || []), file] } }); note(t.id, req.user, 'Wrote the tenancy agreement from the template'); return { ...file, canSign: canSignNow(repo.get('tenancies', t.id)) };
    })(req, res);
  });
}
