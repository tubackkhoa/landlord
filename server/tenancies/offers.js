// The offer notice: the landlord reads what the tenants offer and accepts or refuses it in the landlord hub (detail.offer).
// It does not hold up the other steps. Older tenancies had theirs in the old system.
import { repo, transaction } from '../core/db.js';
import { fail } from '../core/http.js';
import { isEmail } from '../core/validate.js';
import { gmailStatus } from '../email/gmail.js';
import { sendAndKeep } from '../email/log.js';
import { offerMessage } from '../email/messages.js';
import { notifyAgency, tenancyPage } from '../email/notify.js';
import { letterPdf } from '../letters/letter.js';
import { placeOf } from '../letters/templates.js';
import { sendFile, storeFile } from '../records/files.js';
import { tenancyOf } from './find.js';
import { note } from './journal.js';

const landlordsOf = t => repo.getMany('landlords', repo.get('properties', t.property.id)?.landlordIds);

export const offerStep = t => {
  const o = t.detail?.offer;
  return {
    isApplicable: true,
    status: o?.answer === 'accepted' ? 'complete' : 'in-progress',
    statusReason: !o?.sentAt ? 'readyToSend' : o.answer === 'refused' ? 'refused' : 'waitingForLandlord',
  };
};
const setOffer = (id, offer) => {
  const t = repo.get('tenancies', id);
  repo.update('tenancies', id, { detail: { ...t.detail, offer } });
};

export function offerRoutes(app) {
  app.post('/api/tenancies/:id/offer', async (req, res) => {
    // send it, or send it again after a change
    const t = tenancyOf(req),
      to = landlordsOf(t).filter(l => isEmail(l.email));
    if ([6, 7].includes(t.tenancy.stage))
      fail(409, 'Everyone has signed the agreement, so an offer notice is no longer needed');
    if (!t.detail?.tenants?.length) fail(409, 'Add the tenants first');
    if (!to.length) fail(409, 'The landlord of this property has no email address');
    if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    const content = await letterPdf('offer', t),
      results = [];
    for (const l of to)
      results.push(
        await sendAndKeep(
          t.id,
          req.user,
          { landlordId: l.id },
          'Offer notice',
          offerMessage(t, l, { name: 'Offer notice', fileName: 'Offer notice.pdf', mime: 'application/pdf', content }),
        ),
      );
    if (results.some(r => r.status === 'sent'))
      transaction(() => {
        if (!repo.get('tenancies', t.id)) return;
        setOffer(t.id, {
          sentAt: new Date().toISOString(),
          sentBy: req.user.name,
          version: (t.detail.offer?.version || 0) + 1,
          ...storeFile({ fileName: 'Offer notice.pdf', data: content.toString('base64') }, { tenancyId: t.id }),
        });
        note(t.id, req.user, 'Sent the offer notice to the landlord');
      });
    res.json({ results: results.map(({ html, text, ...r }) => r) });
  });
}

// ---- landlord hub: only the landlords of the property (routes/landlord/ checks that and passes the tenancy) ----
export const offerFor = t => {
  const o = t.detail?.offer;
  if (!o?.sentAt) fail(404, 'not found');
  return {
    id: t.id,
    address: placeOf(t),
    sentAt: o.sentAt,
    version: o.version,
    answer: o.answer || null,
    answeredAt: o.answeredAt || null,
    answeredBy: o.answeredBy || null,
    note: o.note || '',
  };
};

export const offerWaits = t => !!t.detail?.offer?.sentAt && !t.detail.offer.answer && t.tenancy.stage !== 6;

export const sendOffer = (res, t) => {
  offerFor(t);
  sendFile(res, t.detail.offer.fileId);
}; // exactly what was sent

export function answerOffer(t, b, user) {
  const o = offerFor(t),
    said = typeof b?.note === 'string' ? b.note.trim().slice(0, 1000) : '';
  if (o.answer) fail(409, 'This offer was already answered');
  if (b?.version !== o.version) fail(409, 'Your agent has changed the offer. Reload the page to read it again');
  if (!['accepted', 'refused'].includes(b.answer)) fail(400, 'Accept or refuse the offer');
  setOffer(t.id, {
    ...t.detail.offer,
    answer: b.answer,
    answeredAt: new Date().toISOString(),
    answeredBy: user.name,
    note: said,
  });
  note(t.id, user, `The landlord ${b.answer} the offer${said ? `: ${said}` : ''}`);
  notifyAgency(
    `The landlord ${b.answer} the offer`,
    `${user.name} ${b.answer} the offer for ${placeOf(t)}.${said ? ` They wrote: ${said}` : ''}`,
    tenancyPage(t.id),
  );
  return offerFor(repo.get('tenancies', t.id));
}
