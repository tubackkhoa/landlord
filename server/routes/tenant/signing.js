// Signing the agreement and a changed guide
import { repo } from '../../core/db.js';
import { fail, tx } from '../../core/http.js';
import { notifyAgency, tenancyPage } from '../../email/notify.js';
import { agreementOf, canSignNow, guideWaits, moveOn } from '../../tenancies/lifecycle.js';
import { place } from './application.js';
import { mustHaveOpened, ownRecord, setState } from './state.js';
import { typedName } from './validate.js';
import { me } from './view.js';

export function signingRoutes(r) {
  // The tenant signs by typing their name. The agreement has to be there to read, and it can't change after the first signature
  r.post(
    '/sign',
    tx(req => {
      const [t, own] = ownRecord(req);
      if (own.allSigned) fail(409, 'You have already signed this agreement');
      if (!canSignNow(t)) fail(409, 'This agreement is not ready for your signature');
      if (+req.body?.fileId !== agreementOf(t).fileId)
        fail(409, 'Your agent has changed the agreement. Reload the page to read it again');
      const name = typedName(req, own);
      mustHaveOpened(req, t, 'agreement');
      repo.update('tenancies', t.id, {
        detail: {
          ...t.detail,
          tenants: t.detail.tenants.map(x =>
            x.id === own.id ? { ...x, allSigned: true, signedAt: new Date().toISOString(), signedName: name } : x,
          ),
        },
      });
      moveOn(t.id);
      if (repo.get('tenancies', t.id).tenancy.stage === 7)
        notifyAgency(
          'Everyone has signed',
          `All parties have signed the agreement for ${place(t)}. You can now execute the tenancy.`,
          tenancyPage(t.id),
        );
      return me(req);
    }),
  );

  // A guide that was changed after the application
  r.post(
    '/guide',
    tx(req => {
      const [t, own] = ownRecord(req);
      if (!guideWaits(t, own)) fail(409, 'There is no new guide to sign');
      if (+req.body?.fileId !== t.detail.guideRevision.fileId)
        fail(409, 'Your agent has changed the guide. Reload the page to read it again');
      const name = typedName(req, own);
      mustHaveOpened(req, t, 'guide');
      setState(req.tid, { guideSigned: { fileId: t.detail.guideRevision.fileId, at: new Date().toISOString(), name } });
      return me(req);
    }),
  );
}
