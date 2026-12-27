// Emails to tenants, sent through Resend's HTTPS API (the server's host blocks the SMTP ports).
// Off until RESEND_API_KEY and MAIL_FROM are set. Every attempt is kept in tenancy.detail.emails.
import { repo } from './db.js';
import { fail } from './crud.js';

const settings = () => ({ key: process.env.RESEND_API_KEY, from: process.env.MAIL_FROM, url: process.env.PUBLIC_URL?.replace(/\/+$/, '') });
export const mailReady = () => { const s = settings(); return !!(s.key && s.from && s.url); };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export function inviteMessage(tenancy, tenant) {
  const company = repo.kvGet('company') || {}, a = tenancy.property.address;
  const agency = company.name || 'Your letting agent';
  const address = [a.address1, a.address2, a.city, a.postcode].filter(Boolean).join(', ');
  const start = new Date(tenancy.tenancy.startDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const link = `${settings().url}/#/sign-in?role=tenant`;
  const lines = [
    `Dear ${tenant.contactDetails?.forename || tenant.contactDetails?.fullname || 'tenant'},`,
    `${agency} has added you to the tenancy at ${address}, starting on ${start}.`,
    `Sign in to see your tenancy. Use the account that has this email address: ${tenant.email}`,
  ];
  const end = `If you weren't expecting this email, please contact ${agency}${company.phone ? ` on ${company.phone}` : ''}.`;
  return {
    from: settings().from, to: [tenant.email], subject: `Your tenancy at ${address}`.replace(/\s+/g, ' '),
    ...(company.email && { reply_to: company.email }),
    text: [...lines, link, end].join('\n\n'),
    html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#222">${lines.map(l => `<p>${esc(l)}</p>`).join('')}<p><a href="${esc(link)}" style="display:inline-block;padding:10px 18px;background:#0b7a75;color:#fff;border-radius:6px;text-decoration:none">Sign in</a></p><p style="color:#666">${esc(end)}</p></div>`,
  };
}

async function send(message) {
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { authorization: `Bearer ${settings().key}`, 'content-type': 'application/json' }, body: JSON.stringify(message) });
    const out = await r.json().catch(() => ({}));
    return r.ok ? { status: 'sent', providerId: out.id } : { status: 'failed', error: out.message || `The email service answered ${r.status}` };
  } catch (e) {
    return { status: 'failed', error: e.name === 'TimeoutError' ? 'The email service did not answer' : 'Could not reach the email service' };
  }
}

export function mailRoutes(app) {
  app.get('/api/email-status', (req, res) => res.json({ ready: mailReady() }));
  // Emails every tenant on the tenancy; answers with one result per tenant
  app.post('/api/tenancies/:id/emails', async (req, res) => {
    if (!/^\d{1,15}$/.test(req.params.id)) fail(400, 'id must be a whole number');
    const t = repo.get('tenancies', req.params.id) || fail(404, 'not found');
    if (!mailReady()) fail(503, "Email sending hasn't been set up yet");
    const tenants = (t.detail?.tenants || []).filter(x => x.email);
    if (!tenants.length) fail(400, 'This tenancy has no tenants with an email address');
    const results = [];
    for (const x of tenants) results.push({ tenantId: x.id, to: x.email, at: new Date().toISOString(), by: req.user.name, ...await send(inviteMessage(t, x)) });
    for (const r of results) if (r.status === 'failed') console.error(`email for tenancy ${t.id}, tenant ${r.tenantId} failed: ${r.error}`);
    const now = repo.get('tenancies', t.id); // it may have been edited or deleted while sending
    if (now) repo.update('tenancies', t.id, { detail: { ...now.detail, emails: [...(now.detail?.emails || []), ...results] } });
    res.json({ results });
  });
}
