// Emails that an agent sends from a tenancy, and the test email
import { db, repo, transaction } from '../core/db.js';
import { fail } from '../core/http.js';
import { isEmail } from '../core/validate.js';
import { update } from '../records/index.js';
import { attachStandard, forEmail } from '../tenancies/documents.js';
import { note } from '../tenancies/journal.js';
import { landlordsToSign, nextStep } from '../tenancies/lifecycle.js';
import { gmailRoutes, gmailStatus, sendGmail } from './gmail.js';
import { keep, sendAndKeep, stamp } from './log.js';
import {
  inviteMessage,
  landlordAgreementMessage,
  nextStepMessage,
  sender,
  SETTINGS_PAGE,
  termsMessage,
  testMessage,
} from './messages.js';

export function mailRoutes(app) {
  // An email that was sent before: read it, send it again, or send yourself a copy
  const kept = req => {
    const t = (/^\d{1,15}$/.test(req.params.id) && repo.get('tenancies', req.params.id)) || fail(404, 'not found'),
      e = (t.detail?.emails || []).find(e => e.id === req.params.eid) || fail(404, 'not found');
    return [t, e];
  };
  app.post('/api/tenancies/:id/emails/:eid/again', async (req, res) => {
    const [t, e] = kept(req),
      copy = req.body?.to === 'me';
    if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    if (copy && !isEmail(req.user.email)) fail(400, 'Your user has no email address');
    const person = e.tenantId ? t.detail.tenants.find(x => x.id === e.tenantId) : repo.get('landlords', e.landlordId);
    if (!copy && !person) fail(409, 'This person is no longer on the tenancy');
    const attachments = (e.fileIds || [])
      .map(id => db.prepare('SELECT id fileId, name fileName, mime, content FROM files WHERE id = ?').get(id))
      .filter(Boolean)
      .map(f => ({ ...f, content: Buffer.from(f.content) }));
    const message = {
      fromName: sender().agency,
      replyTo: sender().company.email,
      to: copy ? req.user.email : person.email,
      subject: e.subject,
      text: e.text,
      html: e.html,
      attachments,
    };
    const out = copy
      ? await sendGmail(message)
      : await sendAndKeep(t.id, req.user, { tenantId: e.tenantId, landlordId: e.landlordId }, e.about, message);
    if (out.status !== 'sent') fail(502, `The email could not be sent: ${out.error}`);
    res.json({ to: message.to });
  });
  gmailRoutes(app, { settingsPage: SETTINGS_PAGE, testMessage });
  // Emails every tenant on the tenancy; answers with one result per person. { type: 'next' } emails only those with something to do, landlords who have to sign too
  app.post('/api/tenancies/:id/emails', async (req, res) => {
    if (!/^\d{1,15}$/.test(req.params.id)) fail(400, 'id must be a whole number');
    let t = repo.get('tenancies', req.params.id) || fail(404, 'not found');
    const next = req.body?.type === 'next';
    if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    const withEmail = (t.detail?.tenants || []).filter(x => x.email),
      tenants = next ? withEmail.filter(x => nextStep(t, x)) : withEmail;
    const landlords = next ? landlordsToSign(t).filter(l => isEmail(l.email)) : [];
    if (!tenants.length && !landlords.length)
      fail(400, next ? 'Nobody has anything to do at the moment' : 'This tenancy has no tenants with an email address');
    if (!next) t = transaction(() => attachStandard(t, req.user.name));
    const files = next ? null : forEmail(t);
    const results = [],
      send = async (who, about, message) =>
        results.push({ ...stamp(who, message, req.user, about), ...(await sendGmail(message)) });
    for (const x of tenants)
      await send(
        { tenantId: x.id },
        next ? nextStep(t, x).title : 'Tenancy details and documents',
        next ? nextStepMessage(t, x, nextStep(t, x)) : inviteMessage(t, x, files),
      );
    for (const l of landlords)
      await send({ landlordId: l.id }, 'Sign the tenancy agreement', landlordAgreementMessage(t, l));
    for (const r of results)
      if (r.status === 'failed')
        console.error(
          `email for tenancy ${t.id}, ${r.tenantId ? `tenant ${r.tenantId}` : `landlord ${r.landlordId}`} failed: ${r.error}`,
        );
    const now = repo.get('tenancies', t.id); // it may have been edited or deleted while sending
    if (now)
      transaction(() => {
        keep(t.id, results);
        if (results.some(r => r.status === 'sent'))
          note(
            t.id,
            req.user,
            `Emailed ${results
              .filter(r => r.status === 'sent')
              .map(r => r.to)
              .join(', ')}: ${results[0].about}`,
          );
        if (!next && now.tenancy.stage === 1 && results.some(r => r.status === 'sent'))
          update('tenancies', t.id, { stage: 2 }, { user: req.user }); // invited, so no longer a draft
      });
    res.json({ results: results.map(({ html, text, ...r }) => r) });
  });
  // Terms of Business: asks the landlord to sign
  app.post('/api/terms/:id/email', async (req, res) => {
    const x = (/^\d{1,15}$/.test(req.params.id) && repo.get('terms', req.params.id)) || fail(404, 'not found'),
      l = repo.get('landlords', x.landlordId) || fail(404, 'not found');
    if (x.status === 'signed') fail(409, 'These terms are already signed');
    if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    if (!isEmail(l.email)) fail(400, 'This landlord has no valid email address');
    const out = await sendGmail(termsMessage(x, l));
    if (out.status !== 'sent') fail(502, `The email could not be sent: ${out.error}`);
    if (repo.get('terms', x.id)) repo.update('terms', x.id, { emailedAt: new Date().toISOString() });
    res.json({ sentTo: l.email });
  });
}
