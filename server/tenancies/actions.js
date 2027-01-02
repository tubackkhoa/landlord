// What agents do with a tenancy besides editing it: answer what tenants asked for in their portal, and review the rent.
import { reviewProblem } from '../../shared/tenancy.js';
import { repo, transaction } from '../core/db.js';
import { today } from '../core/format.js';
import { fail, tx } from '../core/http.js';
import { validDate } from '../core/validate.js';
import { gmailStatus } from '../email/gmail.js';
import { sendAndKeep } from '../email/log.js';
import { guideMessage } from '../email/messages.js';
import { rentOf } from '../letters/templates.js';
import { storeFile } from '../records/files.js';
import { create, remove, update } from '../records/index.js';
import { forEmail } from './documents.js';
import { tenancyOf, tenantOf } from './find.js';
import { note } from './journal.js';
import { depositDeadline, moveInPayment, nextStep, tenantState, tenantSteps } from './lifecycle.js';

const saveDetail = (t, patch) => repo.update('tenancies', t.id, { detail: { ...t.detail, ...patch } });
const sameEmail = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

// Per tenant: their application answers, guarantor and deletion request
export const portalOf = t =>
  Object.fromEntries(
    (t.detail?.tenants || []).map(x => {
      const s = tenantState(x.id);
      return [
        x.id,
        {
          steps: tenantSteps(t),
          application: s.application || {},
          references: s.references || null,
          next: nextStep(t, x)?.key || null,
          guarantor: s.guarantor || null,
          deleteRequestedAt: s.deleteRequestedAt || null,
        },
      ];
    }),
  );

// Everything tenants are waiting for, for the home page
export const tenantRequests = () =>
  repo
    .all('tenancies')
    .flatMap(t => [
      ...(depositDeadline(t)
        ? [
            {
              tenancyId: t.id,
              tenantId: 0,
              name: (t.detail.tenants || []).map(x => x.contactDetails?.fullname).join(', '),
              address: t.property.address,
              type: 'deposit',
              at: t.detail.moveIn.receivedAt,
              until: depositDeadline(t),
            },
          ]
        : []),
      ...(t.detail?.tenants || []).flatMap(x => {
        const s = tenantState(x.id),
          row = {
            tenancyId: t.id,
            tenantId: x.id,
            name: x.contactDetails?.fullname,
            email: (x.email || '').trim().toLowerCase(),
            address: t.property.address,
          };
        return [
          ...(s.references?.submittedAt && !s.references.passedAt && !s.references.rejectedAt && t.tenancy.stage <= 4
            ? [{ ...row, type: 'references', at: s.references.submittedAt }]
            : []),
          ...(s.guarantor ? [{ ...row, type: 'guarantor', at: s.guarantor.requestedAt }] : []),
          ...(s.deleteRequestedAt ? [{ ...row, type: 'deletion', at: s.deleteRequestedAt }] : []),
        ];
      }),
    ])
    .filter(
      (x, i, all) => x.type !== 'deletion' || all.findIndex(y => y.type === 'deletion' && y.email === x.email) === i,
    )
    .sort((a, b) => b.at.localeCompare(a.at)); // one deletion request per person

const review = t => ({ rentReviews: [], currentRentReview: null, ...t.detail?.['rent-review'] });

// The first rent and deposit arrived. The first rent also counts on the Rent page
export function receiveMoveIn(t, user) {
  const p = moveInPayment(t),
    rentPaymentId =
      p.rent > 0
        ? create(
            'rent_payments',
            {
              tenancyId: t.id,
              month: t.tenancy.startDate.slice(0, 7),
              date: today(),
              amount: p.rent,
              note: 'First rent, with the move-in payment',
            },
            { user },
          ).id
        : null;
  saveDetail(t, {
    moveIn: { rentPaymentId, receivedAt: new Date().toISOString(), receivedBy: user.name, amount: p.total },
  });
}

export function tenancyActions(app) {
  // Accept: the guarantor goes on the tenancy. Refuse: the tenant can enter someone else.
  app.post(
    '/api/tenancies/:id/tenants/:tid/guarantor',
    tx(req => {
      const t = tenancyOf(req),
        x = tenantOf(req, t),
        s = tenantState(x.id),
        g = s.guarantor || fail(404, 'This request no longer exists');
      if (typeof req.body?.accept !== 'boolean') fail(400, 'accept must be true or false');
      if (req.body.accept) {
        const guarantor = {
          id: x.id,
          stage: 7,
          name: [g.title, g.firstName, g.lastName].filter(Boolean).join(' '),
          email: g.email,
          phone: g.phone,
          acceptedAt: new Date().toISOString(),
        };
        const tenants = t.detail.tenants.map(y => (y.id === x.id ? { ...y, needsGuarantor: true, guarantor } : y)),
          i = tenants.findIndex(y => y.id === x.id);
        repo.update('tenancies', t.id, {
          tenancy: {
            ...t.tenancy,
            tenants: (t.tenancy.tenants || []).map((y, j) => (j === i ? { ...y, needsGuarantor: true, guarantor } : y)),
          },
          detail: { ...t.detail, tenants },
        });
      }
      const { guarantor: _, ...rest } = s;
      repo.kvSet(`tenant_state:${x.id}`, rest);
      return { ok: true };
    }),
  );
  // The agency decides what it has to keep by law, so nothing is deleted here: this only closes the request
  app.delete(
    '/api/tenancies/:id/tenants/:tid/deletion-request',
    tx(req => {
      const { email } = tenantOf(req, tenancyOf(req));
      for (const t of repo.all('tenancies'))
        for (const x of t.detail?.tenants || [])
          if (sameEmail(x.email, email)) {
            const { deleteRequestedAt, ...rest } = tenantState(x.id);
            if (deleteRequestedAt) repo.kvSet(`tenant_state:${x.id}`, rest);
          }
      return { ok: true };
    }),
  );

  app.put(
    '/api/tenancies/:id/move-in-payment',
    tx((req, ctx) => {
      // the agent saw the first rent and deposit arrive (or takes that back)
      const t = tenancyOf(req);
      if (typeof req.body?.received !== 'boolean') fail(400, 'received must be true or false');
      const was = t.detail?.moveIn;
      if (req.body.received === !!was?.receivedAt)
        fail(409, req.body.received ? 'This payment was already recorded' : 'No payment was recorded');
      if (was?.rentPaymentId && repo.get('rent_payments', was.rentPaymentId))
        remove('rent_payments', was.rentPaymentId, ctx);
      if (req.body.received) receiveMoveIn(t, req.user);
      else saveDetail(t, { moveIn: undefined });
      return { ok: true };
    }),
  );

  // Start or change a rent increase. The agent gives the tenants the official notice (Form 4A) and records when
  app.put(
    '/api/tenancies/:id/rent-review',
    tx(req => {
      const t = tenancyOf(req),
        b = req.body || {},
        rent = Math.round(+b.rent * 100) / 100,
        r = review(t),
        was = r.currentRentReview,
        day = (v, label) => validDate(v, label)?.slice(0, 10) || null;
      if (t.tenancy.stage !== 6) fail(409, 'Only a complete tenancy can have a rent review');
      const effectiveDate = day(b.effectiveDate, 'Start date of the new rent');
      if (!(rent > 0)) fail(400, 'New rent must be more than 0');
      if (!effectiveDate) fail(400, 'Start date of the new rent is required');
      const servedOn = day(b.servedOn, 'Date the notice was given') || was?.servedOn || today(),
        known = r.rentReviews.at(-1)?.effectiveDate?.slice(0, 10) || null,
        lastIncrease = [day(b.lastIncrease, 'Last rent increase'), known].filter(Boolean).sort().at(-1) || null;
      const problem = reviewProblem({
        type: t.tenancy.type,
        startDate: t.tenancy.startDate,
        lastIncrease,
        servedOn,
        effectiveDate,
      });
      if (problem) fail(400, problem);
      saveDetail(t, {
        'rent-review': {
          ...r,
          currentRentReview: {
            rent,
            effectiveDate,
            servedOn,
            lastIncrease,
            billsIncluded: b.billsIncluded === true,
            billsNote: String(b.billsNote ?? '')
              .trim()
              .slice(0, 500),
            startedAt: was?.startedAt || new Date().toISOString(),
            startedBy: was?.startedBy || req.user.name,
          },
        },
      });
      note(t.id, req.user, `Rent review: £${rent.toFixed(2)} a month from ${effectiveDate}`);
      return { ok: true };
    }),
  );
  // A changed Tenancy Guide: every tenant reads and signs it again
  app.post('/api/tenancies/:id/guide', async (req, res) => {
    // { fileName, data } or nothing for the agency's own guide
    const t0 = tenancyOf(req),
      b = req.body || {};
    if (t0.tenancy.stage === 6) fail(409, 'This tenancy is complete');
    transaction(() => {
      const t = repo.get('tenancies', t0.id),
        std = (repo.kvGet('standard_documents') || []).findLast(f => f.type === 'guide'),
        f = b.data
          ? storeFile({ fileName: b.fileName || 'Tenancy Guide.pdf', data: b.data }, { tenancyId: t.id })
          : std
            ? { fileName: std.fileName, fileId: std.fileId, fileUrl: `/api/files/${std.fileId}` }
            : fail(400, 'Choose the new guide');
      const same = (t.detail?.files || []).findLast(x => x.type === 'guide');
      if (same?.fileId === f.fileId) fail(409, 'The tenants already have this guide. Add the new one first');
      saveDetail(t, {
        files: [
          ...(t.detail?.files || []),
          { type: 'guide', ...f, addedAt: new Date().toISOString(), addedBy: req.user.name },
        ],
        guideRevision: { fileId: f.fileId, at: new Date().toISOString(), by: req.user.name },
      });
      for (const x of t.detail?.tenants || []) {
        const s = tenantState(x.id);
        if (s.application?.tenancyGuide) {
          const { tenancyGuide: _, ...application } = s.application;
          repo.kvSet(`tenant_state:${x.id}`, { ...s, application });
        }
      }
      note(t.id, req.user, 'Changed the Tenancy Guide. The tenants sign it again');
    });
    const t = repo.get('tenancies', t0.id),
      results = [],
      files = forEmail(t).attachments.filter(a => a.type === 'guide');
    if (gmailStatus().ready && t.tenancy.stage > 1)
      for (const x of (t.detail.tenants || []).filter(x => x.email))
        results.push(
          await sendAndKeep(t.id, req.user, { tenantId: x.id }, 'Tenancy Guide changed', guideMessage(t, x, files)),
        );
    res.json({
      emailed: results.filter(r => r.status === 'sent').map(r => r.to),
      failed: results.filter(r => r.status === 'failed').map(r => r.to),
    });
  });
  app.delete(
    '/api/tenancies/:id/rent-review',
    tx(req => {
      const t = tenancyOf(req),
        r = review(t);
      if (!r.currentRentReview) fail(404, 'No rent review');
      saveDetail(t, { 'rent-review': { ...r, currentRentReview: null } });
      return { ok: true };
    }),
  );
  app.post(
    '/api/tenancies/:id/rent-review/apply',
    tx((req, ctx) => {
      const t = tenancyOf(req),
        r = review(t),
        now = r.currentRentReview || fail(404, 'No rent review');
      if (now.effectiveDate > today()) fail(409, 'The new rent has not started yet');
      const { amount: previousRent, frequency } = rentOf(t); // the new rent is paid as often as the old one
      saveDetail(repo.get('tenancies', t.id), {
        'rent-review': {
          ...r,
          currentRentReview: null,
          rentReviews: [
            ...r.rentReviews,
            {
              effectiveDate: now.effectiveDate,
              servedOn: now.servedOn,
              previousRent,
              rent: now.rent,
              appliedAt: new Date().toISOString(),
              appliedBy: req.user.name,
            },
          ],
        },
      });
      update('tenancies', t.id, { rentAmount: now.rent, rentFrequency: frequency }, ctx);
      return { ok: true };
    }),
  );
}
