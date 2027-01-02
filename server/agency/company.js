// The agency's own details, and who is signed in
import { log } from '../core/audit.js';
import { repo } from '../core/db.js';
import { fail, tx } from '../core/http.js';
import { isEmail } from '../core/validate.js';

const bad = message => fail(400, message);
const texts = (o, labels) => {
  if (o == null || typeof o !== 'object' || Array.isArray(o)) bad('Send an object');
  return Object.fromEntries(
    Object.entries(labels)
      .filter(([k]) => k in o)
      .map(([k, label]) => {
        const v = o[k];
        if (v != null && typeof v !== 'string') bad(`${label} must be text`);
        const s = (v || '').trim();
        if (s.length > 200) bad(`${label} is too long`);
        return [k, s];
      }),
  );
};

export function companyRoutes(app) {
  app.get('/api/session', (req, res) => {
    const { name, email, firstName } = req.user,
      c = repo.kvGet('company') || {};
    res.json({
      userRoleGroup: req.user.isAdmin ? 'Agency admin' : 'Agent',
      user: { fullname: name, forename: firstName, email },
      company: { id: c.id, name: c.name },
    });
  });

  app.get('/api/kv/company', (req, res) => res.json(repo.kvGet('company')));

  // Company profile: its name is on every email, and the bank account is where rent goes, so only admins change it
  app.put(
    '/api/kv/company',
    tx((req, ctx) => {
      if (!req.user.isAdmin) fail(403, 'Only an agency admin can change the company details');
      const b = req.body || {},
        cur = repo.kvGet('company') || {};
      const own = texts(b, {
        name: 'Company name',
        registeredName: 'Registered company name',
        phone: 'Phone number',
        email: 'Email',
        tenancyContactEmail: 'Tenancy contact email',
        scottishRegistrationNumber: 'Registration number (Scotland)',
        welshRegistrationNumber: 'Registration number (Wales)',
      });
      if (own.name === '') bad('Company name is required');
      for (const k of ['email', 'tenancyContactEmail']) if (own[k] && !isEmail(own[k])) bad('Email is not valid');
      const address =
          'address' in b
            ? texts(b.address, {
                line1: 'Address line 1',
                line2: 'Address line 2',
                line3: 'Town or city',
                postcode: 'Postcode',
              })
            : {},
        bankAccount =
          'bankAccount' in b
            ? texts(b.bankAccount, {
                accountName: 'Bank account name',
                accountNumber: 'Bank account number',
                accountSortCode: 'Sort code',
              })
            : {};
      repo.kvSet('company', {
        ...cur,
        ...own,
        address: { ...cur.address, ...address },
        bankAccount: { ...cur.bankAccount, ...bankAccount },
      });
      const bank = Object.keys(bankAccount).some(k => bankAccount[k] !== (cur.bankAccount?.[k] || ''));
      log(ctx.user, bank ? 'changed the client bank account' : 'changed the company details');
      return repo.kvGet('company');
    }),
  );
}
