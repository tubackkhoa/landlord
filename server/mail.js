// Emails to tenants, sent from the connected Gmail account (gmail.js). Every attempt is kept in tenancy.detail.emails.
import { agency, origin, repo } from './db.js';
import { theme } from './branding.js';
import { textOn } from '../shared/theme.js';
import { fail, transaction, update } from './crud.js';
import { attachStandard, forEmail, GOV_GUIDE } from './documents.js';
import { nextStep } from './lifecycle.js';
import { PLATFORM_NAME } from '../shared/platform.js';
import { gmailRoutes, gmailStatus, sendGmail } from './gmail.js';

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

export function mailRoutes(app) {
  gmailRoutes(app, { settingsPage: SETTINGS_PAGE, testMessage });
  // Emails every tenant on the tenancy; answers with one result per tenant. { type: 'next' } only emails those with something to do
  app.post('/api/tenancies/:id/emails', async (req, res) => {
    if (!/^\d{1,15}$/.test(req.params.id)) fail(400, 'id must be a whole number');
    let t = repo.get('tenancies', req.params.id) || fail(404, 'not found'); const next = req.body?.type === 'next';
    if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    const withEmail = (t.detail?.tenants || []).filter(x => x.email), tenants = next ? withEmail.filter(x => nextStep(t, x)) : withEmail;
    if (!tenants.length) fail(400, next ? 'The tenants have nothing to do at the moment' : 'This tenancy has no tenants with an email address');
    if (!next) t = transaction(() => attachStandard(t, req.user.name)); const files = next ? null : forEmail(t);
    const results = [];
    for (const x of tenants) results.push({ tenantId: x.id, to: x.email, at: new Date().toISOString(), by: req.user.name, about: next ? nextStep(t, x).title : 'Tenancy details and documents', ...(files && { documents: files.attachments.map(a => a.fileName) }), ...await sendGmail(next ? nextStepMessage(t, x, nextStep(t, x)) : inviteMessage(t, x, files)) });
    for (const r of results) if (r.status === 'failed') console.error(`email for tenancy ${t.id}, tenant ${r.tenantId} failed: ${r.error}`);
    const now = repo.get('tenancies', t.id); // it may have been edited or deleted while sending
    if (now) transaction(() => {
      repo.update('tenancies', t.id, { detail: { ...now.detail, emails: [...(now.detail?.emails || []), ...results] } });
      if (!next && now.tenancy.stage === 1 && results.some(r => r.status === 'sent')) update('tenancies', t.id, { stage: 2 }, { user: req.user }); // invited, so no longer a draft
    });
    res.json({ results });
  });
}
