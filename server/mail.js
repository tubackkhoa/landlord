// Emails to tenants, sent from the connected Gmail account (gmail.js). Every attempt is kept in tenancy.detail.emails.
import { agency, origin, repo } from './db.js';
import { theme } from './branding.js';
import { textOn } from '../shared/theme.js';
import { fail, transaction, update } from './crud.js';
import { gmailRoutes, gmailStatus, sendGmail } from './gmail.js';

const SETTINGS_PAGE = '/company/main/agent-manage-company/integrations';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export function inviteMessage(tenancy, tenant) {
  const company = repo.kvGet('company') || {}, a = tenancy.property.address;
  const agency = company.name || 'Your letting agent';
  const address = [a.address1, a.address2, a.city, a.postcode].filter(Boolean).join(', ');
  const start = new Date(tenancy.tenancy.startDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const link = `${origin()}/#/sign-in?role=tenant`;
  const lines = [
    `Dear ${tenant.contactDetails?.forename || tenant.contactDetails?.fullname || 'tenant'},`,
    `${agency} has added you to the tenancy at ${address}, starting on ${start}.`,
    `Sign in to see your tenancy, with this email address: ${tenant.email}. You can choose a password the first time, or continue with Google.`,
  ];
  const end = `If you weren't expecting this email, please contact ${agency}${company.phone ? ` on ${company.phone}` : ''}.`;
  return letter({ agency, company, to: tenant.email, subject: `Your tenancy at ${address}`, lines, link, label: 'Sign in', end });
}
function letter({ agency, company, to, subject, lines, link, label, end }) {
  const button = theme()?.brand || '#0b7a75';
  return {
    fromName: agency, to, subject: subject.replace(/\s+/g, ' '), replyTo: company.email,
    text: [...lines, link, end].join('\n\n'),
    html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#222">${lines.map(l => `<p>${esc(l)}</p>`).join('')}<p><a href="${esc(link)}" style="display:inline-block;padding:10px 18px;background:${button};color:${textOn(button)};border-radius:6px;text-decoration:none">${esc(label)}</a></p><p style="color:#666">${esc(end)}</p></div>`,
  };
}

// The token comes after the #, so it never reaches a server log
export function passwordLinkMessage(user, token, minutes) {
  const company = repo.kvGet('company') || {}, name = company.name || agency().name;
  return letter({ agency: name, company, to: user.email, subject: `Choose your password for ${name}`, link: `${origin()}/#/set-password?token=${token}`, label: 'Choose a password',
    lines: [`Dear ${user.firstName || user.name},`, `Use the button below to choose a password for your ${name} account. The link works once, for ${minutes} minutes.`], end: "If you didn't ask for this, you can ignore this email. Nothing changes until the link is used." });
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
  // Emails every tenant on the tenancy; answers with one result per tenant
  app.post('/api/tenancies/:id/emails', async (req, res) => {
    if (!/^\d{1,15}$/.test(req.params.id)) fail(400, 'id must be a whole number');
    const t = repo.get('tenancies', req.params.id) || fail(404, 'not found');
    if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    const tenants = (t.detail?.tenants || []).filter(x => x.email);
    if (!tenants.length) fail(400, 'This tenancy has no tenants with an email address');
    const results = [];
    for (const x of tenants) results.push({ tenantId: x.id, to: x.email, at: new Date().toISOString(), by: req.user.name, ...await sendGmail(inviteMessage(t, x)) });
    for (const r of results) if (r.status === 'failed') console.error(`email for tenancy ${t.id}, tenant ${r.tenantId} failed: ${r.error}`);
    const now = repo.get('tenancies', t.id); // it may have been edited or deleted while sending
    if (now) transaction(() => {
      repo.update('tenancies', t.id, { detail: { ...now.detail, emails: [...(now.detail?.emails || []), ...results] } });
      if (now.tenancy.stage === 1 && results.some(r => r.status === 'sent')) update('tenancies', t.id, { stage: 2 }, { user: req.user }); // invited, so no longer a draft
    });
    res.json({ results });
  });
}
