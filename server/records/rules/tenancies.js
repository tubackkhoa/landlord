// See ../index.js for what build, after and remove do
import { db, repo } from '../../core/db.js';
import { today } from '../../core/format.js';
import { buildTenancy } from '../../tenancies/build.js';
import { note } from '../../tenancies/journal.js';
import { create } from '../index.js';
import { linkTenancy } from '../links.js';
import { property, save, where } from '../lookups.js';

// What an edit changed, for the tenancy's activity log
const STAGE = {
  1: 'Draft',
  2: 'Sign up',
  3: 'Referencing',
  4: 'Referencing',
  5: 'Final signing',
  7: 'All signed',
  6: 'Complete',
};

function changes(a, b) {
  const rent = t => (t.detail?.main?.monthlyRentalAmount?.amount ?? 0) / 100,
    people = t => (t.detail?.tenants || []).map(x => x.contactDetails?.fullname).join(', ');
  return [
    a.tenancy.stage !== b.tenancy.stage && `Status changed from ${STAGE[a.tenancy.stage]} to ${STAGE[b.tenancy.stage]}`,
    rent(a) !== rent(b) && `Rent changed from £${rent(a)} to £${rent(b)} a month`,
    a.tenancy.startDate?.slice(0, 10) !== b.tenancy.startDate && `Start date changed to ${b.tenancy.startDate}`,
    people(a) !== people(b) && `Tenants are now ${people(b) || 'none'}`,
    (a.tenancy.tenancyEndDate || '').slice(0, 10) !== (b.tenancy.tenancyEndDate || '') &&
      `Tenancy end date ${b.tenancy.tenancyEndDate ? `set to ${b.tenancy.tenancyEndDate}` : 'removed'}`,
    (a.detail?.deposit?.amount || 0) !== (b.detail?.deposit?.amount || 0) &&
      `Deposit changed to £${b.detail.deposit.amount}`,
  ].filter(Boolean);
}

export const tenanciesRules = {
  build: (b, prev, ctx) => buildTenancy(b, prev, property(b.propertyId ?? prev?.property.id), ctx.user),
  after(n, prev, ctx) {
    if (prev && prev.property.id !== n.property.id) linkTenancy(prev.property.id, n.id, false);
    const what = !prev ? ['Added the tenancy'] : changes(prev, n);
    if (what.length) note(n.id, ctx.user, what.join('. '));
    const end = n.tenancy.tenancyEndDate || n.tenancy.endDate;
    linkTenancy(n.property.id, n.id, true, n.tenancy.stage === 6 && !(end && end.slice(0, 10) < today()));
    // executing the contract of a new tenancy adds the move in
    if (
      prev &&
      prev.tenancy.stage !== 6 &&
      n.tenancy.stage === 6 &&
      !n.tenancy.isRenewal &&
      !where('moves', m => +m.tenancyId === n.id && m.type === 'move-in').length
    )
      create(
        'moves',
        { type: 'move-in', propertyId: n.property.id, tenancyId: n.id, moveDate: n.tenancy.startDate },
        ctx,
      );
  },
  remove(t) {
    linkTenancy(t.property.id, t.id, false);
    for (const m of where('moves', m => +m.tenancyId === t.id)) repo.remove('moves', m.id);
    for (const x of where('policies', x => +x.tenancyId === t.id)) save('policies', x.id, { tenancyId: null });
    for (const x of where('rent_payments', x => x.tenancyId === t.id)) repo.remove('rent_payments', x.id);
    for (const x of t.detail?.tenants || []) repo.kvRemove(`tenant_state:${x.id}`);
    repo.kvRemove(`test_services:${t.id}`);
    db.prepare('DELETE FROM files WHERE tenancy_id = ?').run(t.id);
  },
};
