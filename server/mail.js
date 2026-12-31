// Emails to tenants, sent from the connected Gmail account (gmail.js). Every attempt is kept in tenancy.detail.emails.
import crypto from 'node:crypto';
import { agency, db, origin, repo } from './db.js';
import { theme } from './branding.js';
import { textOn } from '../shared/theme.js';
import { fail, isEmail, transaction, update } from './crud.js';
import { attachStandard, forEmail, GOV_GUIDE } from './documents.js';
import { landlordsToSign, nextStep } from './lifecycle.js';
import { PLATFORM_NAME } from '../shared/platform.js';
import { gmailRoutes, gmailStatus, sendGmail } from './gmail.js';
import { note } from './journal.js';

const SETTINGS_PAGE = '/company/main/agent-manage-company/integrations';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const addressOf = t => { const a = t.property.address; return [a.address1, a.address2, a.city, a.postcode].filter(Boolean).join(', '); };
const day = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const pounds = n => '£' + (+n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const greeting = x => `Dear ${x.contactDetails?.forename || x.contactDetails?.fullname || 'tenant'},`;
const sender = () => { const company = repo.kvGet('company') || {}, name = company.name || 'Your letting agent'; return { company, name, agency: `${name} via ${PLATFORM_NAME}`, end: `If you weren't expecting this email, please contact ${name}${company.phone ? ` on ${company.phone}` : ''}.` }; };

// The first email: what was agreed, the documents the law says a tenant must have, and how to start
export function inviteMessage(tenancy, tenant, { attachments, linked }) {
  const { company, name, agency, end } = sender(), address = addressOf(tenancy), d = tenancy.detail || {}, rent = (d.main?.monthlyRentalAmount?.amount ?? 0) / 100, all = [...attachments, ...linked], list = l => l.map(x => x.name).join(', ');
  return letter({ agency, company, to: tenant.email, subject: `Your tenancy at ${address}`, link: `${origin()}/#/sign-in?role=tenant`, label: 'Sign in and start', end, attachments, lines: [
    greeting(tenant), `${name} has added you to the tenancy at ${address}, starting on ${day(tenancy.tenancy.startDate)}. The rent is ${pounds(rent)} a month${d.deposit?.amount > 0 ? ` and the deposit is ${pounds(d.deposit.amount)}` : ''}. If anything here is wrong, tell ${name} before you go on.`,
    ...(attachments.length ? [`Attached: ${list(attachments)}. Please read and keep them.`] : []), ...(linked.length ? [`Too large to attach, so open them in your account: ${list(linked)}.`] : []),
    ...(all.some(x => x.type === 'guide') ? [] : [{ text: 'Your rights and duties as a tenant are explained in the government guide', label: GOV_GUIDE.name, url: GOV_GUIDE.url }]),
    `Next, sign in to your ${PLATFORM_NAME} account and complete your application. Use this email address: ${tenant.email}. You can choose a password the first time, or continue with Google.`] });
}
// Later emails: the one thing this tenant has to do now (nextStep in lifecycle.js)
export function nextStepMessage(tenancy, tenant, step) {
  const { company, agency, end } = sender(), address = addressOf(tenancy);
  return letter({ agency, company, to: tenant.email, subject: `${step.title}: ${address}`, link: `${origin()}/#/sign-in?${new URLSearchParams({ role: 'tenant', next: step.to })}`, label: 'Sign in and continue', end,
    lines: [greeting(tenant), `The next step for your tenancy at ${address}: ${step.title[0].toLowerCase()}${step.title.slice(1)}. ${step.text}`, `Sign in to your ${PLATFORM_NAME} account with this email address: ${tenant.email}`] });
}
const signIn = (role, next) => `${origin()}/#/sign-in?${new URLSearchParams({ role, next })}`;
const landlordMessage = (l, subject, text, next) => {
  const { company, agency, end } = sender();
  return letter({ agency, company, to: l.email, subject, link: signIn('landlord', next), label: 'Read and sign', end, lines: [`Dear ${l.name},`, text, `Sign in to your ${PLATFORM_NAME} account with this email address: ${l.email}. You can choose a password the first time, or continue with Google.`] });
};
export const landlordAgreementMessage = (t, l) => landlordMessage(l, `Sign the tenancy agreement: ${addressOf(t)}`, `The tenancy agreement for ${addressOf(t)}, starting on ${day(t.tenancy.startDate)}, is ready for you to read and sign.`, `/landlord-hub/sign/${t.id}`);
export const termsMessage = (x, l) => landlordMessage(l, `Terms of Business: ${x.address}`, `${sender().name} has sent you Terms of Business for ${x.address} to read and sign.`, `/landlord-hub/terms/${x.id}`);
export function agencyMessage(to, subject, line, page) {
  const company = repo.kvGet('company') || {};
  return letter({ agency: PLATFORM_NAME, company: {}, to, subject, link: signIn('agent', page), label: 'Open', lines: [line], end: `Sent to ${company.name || 'your agency'} by ${PLATFORM_NAME}. To send these to another address, change the tenancy contact email under Manage branch > Company details.` });
}
function letter({ agency, company, to, subject, lines, link, label, end, attachments }) {
  const button = theme()?.brand || '#0b7a75';
  return {
    fromName: agency, to, subject: subject.replace(/\s+/g, ' '), replyTo: company.email, attachments,
    text: [...lines.map(l => (l.url ? `${l.text}: ${l.url}` : l)), link, end].join('\n\n'),
    html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#222">${lines.map(l => `<p>${l.url ? `${esc(l.text)}: <a href="${esc(l.url)}">${esc(l.label)}</a>` : esc(l)}</p>`).join('')}<p><a href="${esc(link)}" style="display:inline-block;padding:10px 18px;background:${button};color:${textOn(button)};border-radius:6px;text-decoration:none">${esc(label)}</a></p><p style="color:#666">${esc(end)}</p></div>`,
  };
}

// The token comes after the #, so it never reaches a server log
export function passwordLinkMessage(user, token, minutes) {
  const company = repo.kvGet('company') || {};
  return letter({ agency: PLATFORM_NAME, company, to: user.email, subject: `Choose your password for ${PLATFORM_NAME}`, link: `${origin()}/#/set-password?token=${token}`, label: 'Choose a password',
    lines: [`Dear ${user.firstName || user.name},`, `Use the button below to choose a password for your ${PLATFORM_NAME} account. The link works once, for ${minutes} minutes.`], end: "If you didn't ask for this, you can ignore this email. Nothing changes until the link is used." });
}

export function applicationMessage(a, link) {
  const company = repo.kvGet('company') || {}, agency = company.name || 'Your letting agent', address = [a.propertyAddress?.line1, a.propertyAddress?.line2, a.propertyAddress?.line3, a.propertyAddress?.postcode].filter(Boolean).join(', ');
  return letter({ agency, company, to: a.applicantEmail, subject: `Your application for ${address}`, link, label: 'Open the form',
    lines: [`Dear ${a.applicantName},`, `Thank you for your interest in ${address}. ${agency} would like you to fill in a short application form.`], end: `If you weren't expecting this email, please ignore it${company.phone ? ` or call ${agency} on ${company.phone}` : ''}.` });
}

const testMessage = () => {
  const name = repo.kvGet('company')?.name || agency().name, text = `Gmail is connected. ${name} can now email tenants from this address.`;
  return { fromName: name, subject: 'Test email: Gmail is connected', text, html: `<p>${esc(text)}</p>` };
};

// Sends one email and keeps it with the tenancy (detail.emails), text included, so an agent can read it and send it again
const stamp = (who, message, user, about) => ({ id: crypto.randomUUID(), ...who, to: message.to, at: new Date().toISOString(), by: user?.name || 'System', about, subject: message.subject, text: message.text, html: message.html, ...(message.attachments?.length && { documents: message.attachments.map(a => a.fileName), fileIds: message.attachments.map(a => a.fileId).filter(Boolean) }) });
const keep = (id, entries) => { const t = id && repo.get('tenancies', id); if (t) repo.update('tenancies', id, { detail: { ...t.detail, emails: [...(t.detail?.emails || []), ...entries] } }); };
export async function sendAndKeep(id, user, who, about, message) {
  const entry = { ...stamp(who, message, user, about), ...await sendGmail(message) }; if (id) transaction(() => keep(id, [entry]));
  if (entry.status === 'failed') console.error(`email for tenancy ${id} failed: ${entry.error}`); return entry;
}
const toTenant = (t, x, subject, lines, link, label, attachments) => { const { company, agency, end } = sender(); return letter({ agency, company, to: x.email, subject: `${subject}: ${addressOf(t)}`, link, label, end, attachments, lines: [greeting(x), ...lines] }); };
export const cancelMessage = (t, x) => { const { company, name } = sender(); return toTenant(t, x, 'Your tenancy will not go ahead', [`The tenancy at ${addressOf(t)}, planned from ${day(t.tenancy.startDate)}, has been cancelled. You don't have to do anything else in your account.`, `Do you have questions, for example about a holding deposit? Please contact ${name}${company.phone ? ` on ${company.phone}` : ''}.`], `${origin()}/#/sign-in?role=tenant`, 'Open your account'); };
export const guarantorMessage = (t, x) => toTenant(t, x, 'Please suggest a guarantor', ['Your agent needs a guarantor for your tenancy: someone who pays the rent if you cannot. Please send their details in your account.'], signIn('tenant', `/provide-guarantor/${x.id}`), 'Add a guarantor');
export const guideMessage = (t, x, attachments) => toTenant(t, x, 'Your Tenancy Guide has changed', ['Your agent has changed the Tenancy Guide. Please read the new version and sign it.'], signIn('tenant', `/tenant/${x.id}/guide`), 'Read and sign', attachments);
export function refereeMessage(kind, { to, name }, tenant, answers, token) {
  const { company, name: agencyName, agency, end } = sender(), who = tenant.contactDetails?.fullname;
  return letter({ agency, company, to, subject: `Reference for ${who}`, link: `${origin()}/#/referee/${token}`, label: 'Fill in the form', end, lines: [`Dear ${name},`, kind === 'landlord' ? `${who} wants to rent a home through ${agencyName} and named you as the landlord or agent of ${answers.currentAddress || 'their current home'}.` : `${who} wants to rent a home through ${agencyName} and named you as their employer.`, 'They agreed that we may ask you. Please answer a few short questions; it takes about 2 minutes.'] });
}
export const offerMessage = (t, l, file) => ({ ...landlordMessage(l, `An offer for your property: ${addressOf(t)}`, `We have received an offer for ${addressOf(t)}, starting on ${day(t.tenancy.startDate)}. Please read the attached notice and tell us whether you accept it.`, `/landlord-hub/offer/${t.id}`), attachments: [file] });
export const reportMessage = (t, l, file, signOff) => ({ ...landlordMessage(l, `Reference report: ${addressOf(t)}`, `Attached is the reference report of the tenants for ${addressOf(t)}. ${signOff ? 'Please read it and approve the tenants in your account.' : 'You can read it at any time in your account. You do not have to do anything.'}`, `/landlord-hub/report/${t.id}`), attachments: [file] });

export function mailRoutes(app) {
  // An email that was sent before: read it, send it again, or send yourself a copy
  const kept = req => { const t = (/^\d{1,15}$/.test(req.params.id) && repo.get('tenancies', req.params.id)) || fail(404, 'not found'), e = (t.detail?.emails || []).find(e => e.id === req.params.eid) || fail(404, 'not found'); return [t, e]; };
  app.post('/api/tenancies/:id/emails/:eid/again', async (req, res) => {
    const [t, e] = kept(req), copy = req.body?.to === 'me'; if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet"); if (copy && !isEmail(req.user.email)) fail(400, 'Your user has no email address');
    const person = e.tenantId ? t.detail.tenants.find(x => x.id === e.tenantId) : repo.get('landlords', e.landlordId); if (!copy && !person) fail(409, 'This person is no longer on the tenancy');
    const attachments = (e.fileIds || []).map(id => db.prepare('SELECT id fileId, name fileName, mime, content FROM files WHERE id = ?').get(id)).filter(Boolean).map(f => ({ ...f, content: Buffer.from(f.content) }));
    const message = { fromName: sender().agency, replyTo: sender().company.email, to: copy ? req.user.email : person.email, subject: e.subject, text: e.text, html: e.html, attachments };
    const out = copy ? await sendGmail(message) : await sendAndKeep(t.id, req.user, { tenantId: e.tenantId, landlordId: e.landlordId }, e.about, message); if (out.status !== 'sent') fail(502, `The email could not be sent: ${out.error}`);
    res.json({ to: message.to });
  });
  gmailRoutes(app, { settingsPage: SETTINGS_PAGE, testMessage });
  // Emails every tenant on the tenancy; answers with one result per person. { type: 'next' } emails only those with something to do, landlords who have to sign too
  app.post('/api/tenancies/:id/emails', async (req, res) => {
    if (!/^\d{1,15}$/.test(req.params.id)) fail(400, 'id must be a whole number');
    let t = repo.get('tenancies', req.params.id) || fail(404, 'not found'); const next = req.body?.type === 'next';
    if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    const withEmail = (t.detail?.tenants || []).filter(x => x.email), tenants = next ? withEmail.filter(x => nextStep(t, x)) : withEmail;
    const landlords = next ? landlordsToSign(t).filter(l => isEmail(l.email)) : [];
    if (!tenants.length && !landlords.length) fail(400, next ? 'Nobody has anything to do at the moment' : 'This tenancy has no tenants with an email address');
    if (!next) t = transaction(() => attachStandard(t, req.user.name)); const files = next ? null : forEmail(t);
    const results = [], send = async (who, about, message) => results.push({ ...stamp(who, message, req.user, about), ...await sendGmail(message) });
    for (const x of tenants) await send({ tenantId: x.id }, next ? nextStep(t, x).title : 'Tenancy details and documents', next ? nextStepMessage(t, x, nextStep(t, x)) : inviteMessage(t, x, files));
    for (const l of landlords) await send({ landlordId: l.id }, 'Sign the tenancy agreement', landlordAgreementMessage(t, l));
    for (const r of results) if (r.status === 'failed') console.error(`email for tenancy ${t.id}, ${r.tenantId ? `tenant ${r.tenantId}` : `landlord ${r.landlordId}`} failed: ${r.error}`);
    const now = repo.get('tenancies', t.id); // it may have been edited or deleted while sending
    if (now) transaction(() => {
      keep(t.id, results); if (results.some(r => r.status === 'sent')) note(t.id, req.user, `Emailed ${results.filter(r => r.status === 'sent').map(r => r.to).join(', ')}: ${results[0].about}`);
      if (!next && now.tenancy.stage === 1 && results.some(r => r.status === 'sent')) update('tenancies', t.id, { stage: 2 }, { user: req.user }); // invited, so no longer a draft
    });
    res.json({ results: results.map(({ html, text, ...r }) => r) });
  });
  // Terms of Business: asks the landlord to sign
  app.post('/api/terms/:id/email', async (req, res) => {
    const x = (/^\d{1,15}$/.test(req.params.id) && repo.get('terms', req.params.id)) || fail(404, 'not found'), l = repo.get('landlords', x.landlordId) || fail(404, 'not found');
    if (x.status === 'signed') fail(409, 'These terms are already signed'); if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet"); if (!isEmail(l.email)) fail(400, 'This landlord has no valid email address');
    const out = await sendGmail(termsMessage(x, l)); if (out.status !== 'sent') fail(502, `The email could not be sent: ${out.error}`);
    if (repo.get('terms', x.id)) repo.update('terms', x.id, { emailedAt: new Date().toISOString() });
    res.json({ sentTo: l.email });
  });
}
