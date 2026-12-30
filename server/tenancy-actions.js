// What agents do with a tenancy besides editing it: answer what tenants asked for in their portal, and review the rent.
import { repo } from './db.js';
import { create, fail, remove, tx, update, validDate } from './crud.js';
import { decideReferences } from './references.js';
import { depositDeadline, moveInPayment, nextStep, tenantState, tenantSteps, today } from './lifecycle.js';

const tenancyOf = req => (/^\d{1,15}$/.test(req.params.id) && repo.get('tenancies', req.params.id)) || fail(404, 'not found');
const tenantOf = (req, t) => (t.detail?.tenants || []).find(x => String(x.id) === req.params.tid) || fail(404, 'not found');
const saveDetail = (t, patch) => repo.update('tenancies', t.id, { detail: { ...t.detail, ...patch } });
const sameEmail = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

// Per tenant: their application answers, guarantor and deletion request
export const portalOf = t => Object.fromEntries((t.detail?.tenants || []).map(x => { const s = tenantState(x.id); return [x.id, { steps: tenantSteps(t), application: s.application || {}, references: s.references || null, next: nextStep(t, x)?.key || null, guarantor: s.guarantor || null, deleteRequestedAt: s.deleteRequestedAt || null }]; }));

// Everything tenants are waiting for, for the home page
export const tenantRequests = () => repo.all('tenancies').flatMap(t => [...(depositDeadline(t) ? [{ tenancyId: t.id, tenantId: 0, name: (t.detail.tenants || []).map(x => x.contactDetails?.fullname).join(', '), address: t.property.address, type: 'deposit', at: t.detail.moveIn.receivedAt, until: depositDeadline(t) }] : []), ...(t.detail?.tenants || []).flatMap(x => {
  const s = tenantState(x.id), row = { tenancyId: t.id, tenantId: x.id, name: x.contactDetails?.fullname, email: (x.email || '').trim().toLowerCase(), address: t.property.address };
  return [...(s.references?.submittedAt && !s.references.passedAt && t.tenancy.stage <= 4 ? [{ ...row, type: 'references', at: s.references.submittedAt }] : []), ...(s.guarantor ? [{ ...row, type: 'guarantor', at: s.guarantor.requestedAt }] : []), ...(s.deleteRequestedAt ? [{ ...row, type: 'deletion', at: s.deleteRequestedAt }] : [])];
})]).filter((x, i, all) => x.type !== 'deletion' || all.findIndex(y => y.type === 'deletion' && y.email === x.email) === i).sort((a, b) => b.at.localeCompare(a.at)); // one deletion request per person

const review = t => ({ rentReviews: [], currentRentReview: null, ...t.detail?.['rent-review'] });

export function tenancyActions(app) {
  // Accept: the guarantor goes on the tenancy. Refuse: the tenant can enter someone else.
  app.post('/api/tenancies/:id/tenants/:tid/guarantor', tx(req => {
    const t = tenancyOf(req), x = tenantOf(req, t), s = tenantState(x.id), g = s.guarantor || fail(404, 'This request no longer exists');
    if (typeof req.body?.accept !== 'boolean') fail(400, 'accept must be true or false');
    if (req.body.accept) {
      const guarantor = { id: x.id, stage: 7, name: [g.title, g.firstName, g.lastName].filter(Boolean).join(' '), email: g.email, phone: g.phone, acceptedAt: new Date().toISOString() };
      const tenants = t.detail.tenants.map(y => (y.id === x.id ? { ...y, needsGuarantor: true, guarantor } : y)), i = tenants.findIndex(y => y.id === x.id);
      repo.update('tenancies', t.id, { tenancy: { ...t.tenancy, tenants: (t.tenancy.tenants || []).map((y, j) => (j === i ? { ...y, needsGuarantor: true, guarantor } : y)) }, detail: { ...t.detail, tenants } });
    }
    const { guarantor: _, ...rest } = s; repo.kvSet(`tenant_state:${x.id}`, rest); return { ok: true };
  }));
  // The agency decides what it has to keep by law, so nothing is deleted here: this only closes the request
  app.delete('/api/tenancies/:id/tenants/:tid/deletion-request', tx(req => {
    const { email } = tenantOf(req, tenancyOf(req));
    for (const t of repo.all('tenancies')) for (const x of t.detail?.tenants || []) if (sameEmail(x.email, email)) { const { deleteRequestedAt, ...rest } = tenantState(x.id); if (deleteRequestedAt) repo.kvSet(`tenant_state:${x.id}`, rest); }
    return { ok: true };
  }));

  app.post('/api/tenancies/:id/tenants/:tid/references', tx(req => { decideReferences(tenantOf(req, tenancyOf(req)).id, req.body, req.user.name); return { ok: true }; }));
  app.put('/api/tenancies/:id/move-in-payment', tx((req, ctx) => { // the agent saw the first rent and deposit arrive (or takes that back)
    const t = tenancyOf(req); if (typeof req.body?.received !== 'boolean') fail(400, 'received must be true or false');
    const was = t.detail?.moveIn, p = moveInPayment(t), month = t.tenancy.startDate.slice(0, 7);
    if (req.body.received === !!was?.receivedAt) fail(409, req.body.received ? 'This payment was already recorded' : 'No payment was recorded');
    if (was?.rentPaymentId && repo.get('rent_payments', was.rentPaymentId)) remove('rent_payments', was.rentPaymentId, ctx);
    // the first rent also counts on the Rent page
    const rentPaymentId = req.body.received && p.rent > 0 ? create('rent_payments', { tenancyId: t.id, month, date: today(), amount: p.rent, note: 'First rent, with the move-in payment' }, ctx).id : null;
    saveDetail(t, { moveIn: req.body.received ? { rentPaymentId, receivedAt: new Date().toISOString(), receivedBy: req.user.name, amount: moveInPayment(t).total } : undefined }); return { ok: true };
  }));

  app.put('/api/tenancies/:id/rent-review', tx(req => { // start or change
    const t = tenancyOf(req), rent = Math.round(+req.body?.rent * 100) / 100, from = validDate(req.body?.effectiveDate, 'Start date of the new rent');
    if (t.tenancy.stage !== 6) fail(409, 'Only a complete tenancy can have a rent review');
    if (!(rent > 0)) fail(400, 'New rent must be more than 0'); if (!from) fail(400, 'Start date of the new rent is required');
    const r = review(t); saveDetail(t, { 'rent-review': { ...r, currentRentReview: { rent, effectiveDate: from.slice(0, 10), startedAt: r.currentRentReview?.startedAt || new Date().toISOString(), startedBy: r.currentRentReview?.startedBy || req.user.name } } });
    return { ok: true };
  }));
  app.delete('/api/tenancies/:id/rent-review', tx(req => { const t = tenancyOf(req), r = review(t); if (!r.currentRentReview) fail(404, 'No rent review'); saveDetail(t, { 'rent-review': { ...r, currentRentReview: null } }); return { ok: true }; }));
  app.post('/api/tenancies/:id/rent-review/apply', tx((req, ctx) => {
    const t = tenancyOf(req), r = review(t), now = r.currentRentReview || fail(404, 'No rent review');
    if (now.effectiveDate > today()) fail(409, 'The new rent has not started yet');
    const previousRent = (t.detail?.main?.monthlyRentalAmount?.amount ?? 0) / 100;
    saveDetail(t, { 'rent-review': { ...r, currentRentReview: null, rentReviews: [...r.rentReviews, { effectiveDate: now.effectiveDate, previousRent, rent: now.rent, appliedAt: new Date().toISOString(), appliedBy: req.user.name }] } });
    update('tenancies', t.id, { monthlyRent: now.rent }, ctx); return { ok: true };
  }));
}
