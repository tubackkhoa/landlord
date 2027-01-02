// The agent's side of references: checks, guarantors, referees and the report
import { repo, transaction } from '../core/db.js';
import { fail, tx } from '../core/http.js';
import { newToken } from '../core/passwords.js';
import { isEmail } from '../core/validate.js';
import { gmailStatus, sendGmail } from '../email/gmail.js';
import { sendAndKeep } from '../email/log.js';
import { guarantorMessage, refereeMessage, reportMessage } from '../email/messages.js';
import { sendPdf } from '../letters/pdf.js';
import { storeFile } from '../records/files.js';
import { update } from '../records/index.js';
import { tenancyOf, tenantOf } from '../tenancies/find.js';
import { note } from '../tenancies/journal.js';
import { decideReferences } from './decision.js';
import { REFEREES, setReferee } from './referees.js';
import { reportPdf } from './report.js';
import { addFeed, people, referencesOf, RESULTS, save, SECTIONS, text } from './store.js';

export function referenceRoutes(app) {
  const at = '/api/tenancies/:id/tenants/:tid/references';
  app.post(
    at,
    tx(req => {
      const t = tenancyOf(req),
        x = tenantOf(req, t);
      decideReferences(x.id, req.body, req.user.name);
      note(t.id, req.user, `References of ${x.contactDetails?.fullname}: ${req.body.result}`);
      return { ok: true };
    }),
  );
  app.put(
    `${at}/checks/:section`,
    tx(req => {
      const x = tenantOf(req, tenancyOf(req)),
        r = referencesOf(x.id),
        { section } = req.params,
        { result } = req.body || {};
      if (!Object.hasOwn(SECTIONS, section)) fail(404, 'not found');
      if (result != null && !RESULTS.includes(result)) fail(400, 'Choose a result');
      if (r.passedAt || r.rejectedAt) fail(409, 'These references are already decided. Reopen them first');
      save(x.id, {
        ...r,
        checks: {
          ...r.checks,
          [section]: result
            ? {
                result,
                note: text(req.body.note, 'Note', { required: false, max: 2000 }),
                at: new Date().toISOString(),
                by: req.user.name,
              }
            : undefined,
        },
      });
      addFeed(
        x.id,
        req.user.name,
        `${SECTIONS[section]}: ${{ passed: 'passed', attention: 'needs attention', failed: 'failed' }[result] || 'cleared'}`,
      );
      return { ok: true };
    }),
  );
  app.post(
    `${at}/feed`,
    tx(req => {
      addFeed(tenantOf(req, tenancyOf(req)).id, req.user.name, text(req.body?.text, 'Information', { max: 2000 }));
      return { ok: true };
    }),
  );
  app.post(`${at}/guarantor`, async (req, res) => {
    // asks the tenant to suggest one
    const t = tenancyOf(req),
      x = tenantOf(req, t);
    if (x.guarantor?.name) fail(409, 'This tenant already has a guarantor');
    if (t.tenancy.stage === 6) fail(409, 'This tenancy is complete');
    if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    const out = await sendAndKeep(t.id, req.user, { tenantId: x.id }, 'Guarantor requested', guarantorMessage(t, x));
    if (out.status !== 'sent') fail(502, `The email could not be sent: ${out.error}`);
    transaction(() => {
      const now = repo.get('tenancies', t.id);
      if (!now) return;
      update(
        'tenancies',
        t.id,
        { tenants: people(now).map(p => ({ id: p.id, ...(p.id === x.id && { needsGuarantor: true }) })) },
        { user: req.user },
      );
      addFeed(x.id, req.user.name, 'Asked for a guarantor');
    });
    res.json({ sentTo: x.email });
  });
  app.post(`${at}/referee`, async (req, res) => {
    // { kind, email? }: asks the landlord or employer to fill in their form
    const t = tenancyOf(req),
      x = tenantOf(req, t),
      r = referencesOf(x.id),
      kind = req.body?.kind,
      spec = Object.hasOwn(REFEREES, kind) ? REFEREES[kind] : fail(400, 'Choose the landlord or the employer');
    if (!r.submittedAt) fail(409, 'This tenant has not sent the form yet');
    if (r.passedAt || r.rejectedAt) fail(409, 'These references are already decided. Reopen them first');
    if (r.referees?.[kind]?.completedAt) fail(409, 'This reference has already arrived');
    const to = text(req.body.email || r.referees?.[kind]?.email || r.answers[spec.contact], 'Email', {
      required: false,
    });
    if (!isEmail(to)) fail(400, `Enter the email of the ${kind}`);
    if (to.toLowerCase() === (x.email || '').toLowerCase()) fail(400, 'That is the email of the tenant');
    if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    const token = r.referees?.[kind]?.token || newToken(),
      name = r.answers[spec.name] || `The ${kind}`;
    transaction(() => setReferee(x.id, kind, { token, email: to, name })); // first, so the link works when the email arrives
    const out = await sendGmail(refereeMessage(kind, { to, name }, x, r.answers, token));
    if (out.status !== 'sent') fail(502, `The email could not be sent: ${out.error}`);
    transaction(() => {
      setReferee(x.id, kind, { sentAt: new Date().toISOString() });
      addFeed(x.id, req.user.name, `Asked the ${kind} (${to}) for a reference`);
    });
    res.json({ sentTo: to });
  });
  app.get('/api/tenancies/:id/reference-report', async (req, res) =>
    sendPdf(res, 'reference-report', await reportPdf(tenancyOf(req))),
  );
  app.post('/api/tenancies/:id/reference-report', async (req, res) => {
    // { signOff }: emails it to the landlord
    const t = tenancyOf(req),
      signOff = req.body?.signOff === true,
      to = repo.getMany('landlords', repo.get('properties', t.property.id)?.landlordIds).filter(l => isEmail(l.email));
    if (!people(t).some(p => referencesOf(p.id).submittedAt)) fail(409, 'No tenant has sent their reference form yet');
    if (!to.length) fail(409, 'The landlord of this property has no email address');
    if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    const content = await reportPdf(t),
      results = [];
    for (const l of to)
      results.push(
        await sendAndKeep(
          t.id,
          req.user,
          { landlordId: l.id },
          'Reference report',
          reportMessage(t, l, { fileName: 'Reference report.pdf', mime: 'application/pdf', content }, signOff),
        ),
      );
    if (results.some(r => r.status === 'sent'))
      transaction(() => {
        const now = repo.get('tenancies', t.id);
        if (!now) return;
        repo.update('tenancies', t.id, {
          detail: {
            ...now.detail,
            report: {
              ...storeFile({ fileName: 'Reference report.pdf', data: content.toString('base64') }, { tenancyId: t.id }),
              signOff,
              sentAt: new Date().toISOString(),
              version: (now.detail.report?.version || 0) + 1,
            },
          },
        });
        note(t.id, req.user, 'Sent the reference report to the landlord');
      });
    res.json({ results: results.map(({ html, text, ...r }) => r) });
  });
}
