// The people of a tenancy: add, change or remove one tenant, split the rent, and who looks after it. Also cancelling an offer.
import { rentShares } from '../../shared/tenancy.js';
import { repo, transaction } from '../core/db.js';
import { fail, tx } from '../core/http.js';
import { isEmail } from '../core/validate.js';
import { gmailStatus } from '../email/gmail.js';
import { sendAndKeep } from '../email/log.js';
import { cancelMessage } from '../email/messages.js';
import { remove, update } from '../records/index.js';
import { tenancyOf, tenantOf } from './find.js';
import { note } from './journal.js';
import { agreementOf, hasSignature } from './lifecycle.js';

const text = (v, label, max = 200) => {
  if (v != null && typeof v !== 'string' && typeof v !== 'number') fail(400, `${label} must be text`);
  const s = String(v ?? '').trim();
  return s.length > max ? fail(400, `${label} is too long`) : s;
};
const unsigned = t => {
  if (agreementOf(t) && hasSignature(t))
    fail(
      409,
      'People have already signed the agreement. First set the status back to Referencing, which clears the signatures.',
    );
};

function details(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) fail(400, 'invalid request body');
  const out = {},
    address = (a, label) => {
      if (typeof a !== 'object' || Array.isArray(a)) fail(400, `${label} is not valid`);
      return Object.fromEntries(['line1', 'line2', 'line3', 'postcode', 'country'].map(k => [k, text(a[k], label)]));
    };
  for (const [k, label] of Object.entries({
    title: 'Title',
    forename: 'First name',
    middlename: 'Middle name',
    surname: 'Last name',
    email: 'Email',
    phone: 'Phone',
    salutation: 'Greeting',
    fullname: 'Full name',
  }))
    if (k in b) out[k] = text(b[k], label);
  if ('needsGuarantor' in b) out.needsGuarantor = b.needsGuarantor === true;
  if ('referencingRequired' in b) out.referencingRequired = b.referencingRequired !== false;
  if ('address' in b) out.address = b.address ? address(b.address, 'Current address') : {};
  if ('forwarding' in b)
    out.forwarding = b.forwarding
      ? {
          ...address(b.forwarding, 'Forwarding address'),
          email: text(b.forwarding.email, 'Forwarding email'),
          phone: text(b.forwarding.phone, 'Forwarding phone'),
          nextOfKin: text(b.forwarding.nextOfKin, 'Next of kin'),
        }
      : null;
  if ('payer' in b) {
    out.payer = b.payer
      ? {
          name: text(b.payer.name, 'Payer') || fail(400, 'Who pays the deposit? Enter a name'),
          email: text(b.payer.email, 'Payer email'),
          phone: text(b.payer.phone, 'Payer phone'),
          address: text(b.payer.address, 'Payer address', 400),
        }
      : null;
    if (out.payer?.email && !isEmail(out.payer.email))
      fail(400, 'The email of the person who pays the deposit is not valid');
  }
  return out;
}

// Without references, the agreement still needs to know where the tenant lives now
const needsAddress = (b, x) => {
  if (
    'referencingRequired' in b &&
    !b.referencingRequired &&
    !('address' in b ? b.address : x?.contactDetails?.address)?.line1
  )
    fail(400, 'Add the current address of a tenant who does not fill in the reference form');
  return b;
};
const others = t => (t.detail?.tenants || []).map(x => ({ id: x.id }));

export const sharesOf = t => {
  const list = t.detail?.tenants || [],
    s = rentShares((t.detail?.main?.monthlyRentalAmount?.amount ?? 0) / 100, list);
  return Object.fromEntries(list.map((x, i) => [x.id, s[i]]));
};

export function peopleRoutes(app) {
  app.post(
    '/api/tenancies/:id/tenants',
    tx((req, ctx) => {
      const t = tenancyOf(req);
      unsigned(t);
      return update(
        'tenancies',
        t.id,
        { tenants: [...others(t), needsAddress(details(req.body))] },
        ctx,
      ).detail.tenants.at(-1);
    }),
  );
  app.put(
    '/api/tenancies/:id/tenants/:tid',
    tx((req, ctx) => {
      const t = tenancyOf(req),
        x = tenantOf(req, t),
        b = needsAddress(details(req.body), x);
      if (['forename', 'middlename', 'surname', 'fullname'].some(k => k in b && b[k] !== (x.contactDetails?.[k] || '')))
        unsigned(t);
      return update(
        'tenancies',
        t.id,
        { tenants: others(t).map(o => (o.id === x.id ? { ...b, id: x.id } : o)) },
        ctx,
      ).detail.tenants.find(y => y.id === x.id);
    }),
  );
  app.delete(
    '/api/tenancies/:id/tenants/:tid',
    tx((req, ctx) => {
      const t = tenancyOf(req),
        x = tenantOf(req, t);
      unsigned(t);
      if (t.tenancy.stage === 6) fail(409, 'This tenancy is complete. Its tenants can no longer be removed');
      if (t.tenancy.stage !== 1 && t.detail.tenants.length === 1)
        fail(409, 'A tenancy needs at least one tenant. Add the new one first, or cancel the tenancy');
      update('tenancies', t.id, { tenants: others(t).filter(o => o.id !== x.id) }, ctx);
      repo.kvRemove(`tenant_state:${x.id}`);
      return { ok: true };
    }),
  );
  app.put(
    '/api/tenancies/:id/rent-shares',
    tx(req => {
      // { shares: null } splits evenly
      const t = tenancyOf(req),
        list = t.detail?.tenants || [],
        rent = (t.detail?.main?.monthlyRentalAmount?.amount ?? 0) / 100,
        s = req.body?.shares;
      if (!list.length) fail(409, 'Add the tenants first');
      if (s != null && (typeof s !== 'object' || list.some(x => !(Number(s[x.id]) >= 0) || s[x.id] === '')))
        fail(400, 'Enter an amount for every tenant');
      if (s && list.reduce((n, x) => n + Math.round(s[x.id] * 100), 0) !== Math.round(rent * 100))
        fail(400, `The shares must add up to the rent, £${rent.toFixed(2)}`);
      repo.update('tenancies', t.id, {
        detail: {
          ...t.detail,
          tenants: list.map(x => ({ ...x, rentShare: s ? Math.round(s[x.id] * 100) / 100 : null })),
        },
      });
      note(t.id, req.user, s ? 'Set how the rent is split' : 'Split the rent evenly');
      return sharesOf(repo.get('tenancies', t.id));
    }),
  );
  app.put(
    '/api/tenancies/:id/staff',
    tx(req => {
      // { createdBy } or { administrator }: an agent's id
      const t = tenancyOf(req),
        m = t.detail?.main || {},
        patch = {};
      for (const [k, field, label] of [
        ['createdBy', 'addedBy', 'Created by'],
        ['administrator', 'administrator', 'Assigned administrator'],
      ])
        if (k in (req.body || {})) {
          const a =
              (/^\d{1,15}$/.test(String(req.body[k])) && repo.get('agents', req.body[k])) ||
              fail(400, 'Choose an existing user'),
            name = a.fullname.replace(/\s+/g, ' ');
          // tenancies from the old system keep their own creator field: addedBy marks the ones made here
          if (field === 'addedBy' && !m.addedBy) patch.agentId = +(a.agent_id || a.id);
          else patch[field] = { ...m[field], id: a.id, name };
          note(t.id, req.user, `${label} is now ${name}`);
        }
      if (!Object.keys(patch).length) fail(400, 'Nothing to change');
      const now = repo.get('tenancies', t.id);
      repo.update('tenancies', t.id, { detail: { ...now.detail, main: { ...now.detail?.main, ...patch } } });
      return { ok: true };
    }),
  );
  // Cancel the offer: the tenants hear about it, then the tenancy is removed
  app.post('/api/tenancies/:id/cancel', async (req, res) => {
    const t = tenancyOf(req);
    if (t.tenancy.stage === 6)
      fail(409, 'This tenancy is complete, so it can no longer be cancelled. Add an end date instead');
    if (typeof req.body?.email !== 'boolean') fail(400, 'email must be true or false');
    const people = req.body.email ? (t.detail?.tenants || []).filter(x => isEmail(x.email)) : [];
    if (people.length && !gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    const results = [];
    for (const x of people)
      results.push(await sendAndKeep(null, req.user, { tenantId: x.id }, 'Tenancy cancelled', cancelMessage(t, x)));
    const failed = results.filter(r => r.status === 'failed');
    if (failed.length)
      fail(
        502,
        `Nothing was cancelled, because an email could not be sent to ${failed.map(r => r.to).join(', ')}: ${failed[0].error}`,
      );
    transaction(() => {
      if (repo.get('tenancies', t.id)) remove('tenancies', t.id, { user: req.user });
    });
    res.json({ emailed: results.map(r => r.to) });
  });
}
