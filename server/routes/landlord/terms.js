// Terms of Business
import { repo } from '../../core/db.js';
import { fail, tx } from '../../core/http.js';
import { notifyAgency } from '../../email/notify.js';
import { company } from './properties.js';
import { checkTypedName } from './validate.js';

export const myTerms = req => repo.all('terms').filter(x => req.user.landlordIds.includes(x.landlordId));

export function termsRoutes(r) {
  // Terms of Business
  const termsFor = req => myTerms(req).find(x => String(x.id) === req.params.id) || fail(404, 'not found');
  r.get('/terms/:id', (req, res) => {
    const x = termsFor(req);
    res.json({ ...x, company: company(repo.get('landlords', x.landlordId)) });
  });
  r.post(
    '/terms/:id/sign',
    tx(req => {
      const x = termsFor(req);
      if (x.status === 'signed') fail(409, 'these terms are already signed');
      checkTypedName(req);
      if (req.body.version !== x.version)
        fail(409, 'your agent has changed these terms. Reload the page to read them again');
      notifyAgency(
        'Terms of Business signed',
        `${req.user.name} signed the Terms of Business for ${x.address}.`,
        '/company/main/terms-of-business',
      );
      return repo.update('terms', x.id, {
        status: 'signed',
        signedAt: new Date().toISOString(),
        signedBy: req.user.name,
      });
    }),
  );
}
