// Letter templates, and the tenancy agreement made from one
import { repo } from '../core/db.js';
import { fail, tx } from '../core/http.js';
import { storeFile } from '../records/files.js';
import { tenancyOf } from '../tenancies/find.js';
import { note } from '../tenancies/journal.js';
import { agentSigns, agreementOf, canSignNow, hasSignature, moveOn } from '../tenancies/lifecycle.js';
import { factsOf, letterPdf, signatureText } from './letter.js';
import { pdf, plain, sendPdf } from './pdf.js';
import { fieldsOf, KINDS, placeOf, saved, templateOf } from './templates.js';

export function letterRoutes(app) {
  app.get('/api/letter-templates', (req, res) => res.json(Object.keys(KINDS).map(templateOf)));
  app.put(
    '/api/letter-templates/:kind',
    tx(req => {
      const { kind } = req.params;
      if (!Object.hasOwn(KINDS, kind)) fail(404, 'not found');
      if (!req.user.isAdmin) fail(403, 'Only an agency admin can change the templates');
      const text = req.body?.text;
      if (typeof text !== 'string' || text.trim().length < 50) fail(400, 'The template is too short');
      if (text.length > 60000) fail(400, 'The template is too long');
      const known = Object.keys(fieldsOf({ tenancy: {}, property: { id: 0, address: {} }, detail: {} })),
        wrong = [...text.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)].map(x => x[1]).filter(k => !known.includes(k));
      if (wrong.length) fail(400, `Unknown field: ${wrong[0]}`);
      repo.kvSet('letter_templates', {
        ...saved(),
        [kind]: { text, savedAt: new Date().toISOString(), savedBy: req.user.name },
      });
      return templateOf(kind);
    }),
  );
  app.get('/api/tenancies/:id/letters/:kind', async (req, res) => {
    const t = tenancyOf(req),
      { kind } = req.params;
    if (kind === 'signatures')
      return sendPdf(res, 'signatures', await pdf('Signature record', signatureText(t), { footer: placeOf(t) }));
    if (!Object.hasOwn(KINDS, kind)) fail(404, 'not found');
    sendPdf(res, kind, await letterPdf(kind, t, { draft: kind === 'agreement' || !t.detail?.offer?.sentAt }));
  });
  // Writes the agreement that everyone signs. An admin has to have read and saved the template first: the default text is only a start
  // An agent signs for the landlord, when the terms say so
  app.post(
    '/api/tenancies/:id/countersign',
    tx(req => {
      const t = tenancyOf(req),
        norm = v =>
          String(v ?? '')
            .trim()
            .replace(/\s+/g, ' ')
            .toLowerCase();
      if (!agentSigns(t)) fail(409, 'The landlord signs this agreement');
      if (!canSignNow(t)) fail(409, 'This agreement is not ready to be signed');
      if (t.detail.agentSignature) fail(409, 'This agreement is already signed for the landlord');
      if (+req.body?.fileId !== agreementOf(t).fileId)
        fail(409, 'The agreement has changed. Reload the page to read it again');
      if (norm(req.body.name) !== norm(req.user.name)) fail(400, 'Type your full name exactly as shown');
      repo.update('tenancies', t.id, {
        detail: { ...t.detail, agentSignature: { name: req.user.name, at: new Date().toISOString() } },
      });
      note(t.id, req.user, 'Signed the agreement for the landlord');
      moveOn(t.id);
      return { ok: true };
    }),
  );
  app.post('/api/tenancies/:id/letters/agreement', async (req, res) => {
    const t = tenancyOf(req);
    if (!templateOf('agreement').approved)
      fail(409, 'First read and save the tenancy agreement template under Manage branch > Letter templates');
    if (t.tenancy.stage === 6) fail(409, 'This tenancy is already complete');
    if (agreementOf(t) && hasSignature(t)) fail(409, 'People have already signed this agreement');
    if (!(t.detail?.tenants || []).length) fail(409, 'Add the tenants first');
    if (!repo.get('properties', t.property.id)?.landlordIds?.length)
      fail(409, 'Add the landlord to the property first');
    const f = fieldsOf(t);
    for (const k of ['tenants', 'landlords', 'occupiers'])
      if (plain(f[k] || '').includes('?'))
        fail(
          409,
          'A name has characters that the agreement cannot show. Write it in Western letters, as in the passport',
        );
    const data = (await letterPdf('agreement', t)).toString('base64');
    tx(() => {
      const now = repo.get('tenancies', t.id) || fail(404, 'not found');
      if (JSON.stringify(now) !== JSON.stringify(t)) fail(409, 'The tenancy was changed just now. Please try again');
      const file = {
        type: 'agreement',
        ...storeFile({ fileName: 'Tenancy agreement.pdf', data }, { tenancyId: t.id }),
        written: true,
        facts: factsOf(t),
        addedAt: new Date().toISOString(),
        addedBy: req.user.name,
      };
      repo.update('tenancies', t.id, { detail: { ...now.detail, files: [...(now.detail.files || []), file] } });
      note(t.id, req.user, 'Wrote the tenancy agreement from the template');
      return { ...file, canSign: canSignNow(repo.get('tenancies', t.id)) };
    })(req, res);
  });
}
