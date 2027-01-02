// Rent, month by month: what each running tenancy owes, and the payments an agent recorded. No money moves through here.
import { repo } from '../core/db.js';
import { today } from '../core/format.js';
import { fail } from '../core/http.js';
import { endOf, startOf } from './lifecycle.js';

export const monthlyRent = t =>
  (t.detail?.main?.monthlyRentalAmount?.amount ??
    (t.detail?.tenants || []).reduce((n, x) => n + (+x.rent || 0) * 100, 0)) / 100;

function dueDate(t, month) {
  const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate(),
    day = t.detail?.main?.rentDetails?.dayOfMonth;
  return `${month}-${String(Math.min(day === 'last-day-of-the-month' ? 31 : parseInt(day) || +startOf(t).slice(8), last)).padStart(2, '0')}`;
}

export function rentMonth(month) {
  const listed = new Set(repo.all('properties').flatMap(p => p.currentTenancies || [])),
    payments = Map.groupBy(
      repo.all('rent_payments').filter(x => x.month === month),
      x => x.tenancyId,
    );
  const rows = repo
    .all('tenancies')
    .filter(
      t =>
        payments.has(t.id) ||
        (t.tenancy.stage === 6 &&
          startOf(t).slice(0, 7) <= month &&
          (endOf(t) ? endOf(t).slice(0, 7) >= month : listed.has(t.id))),
    )
    .map(t => {
      const paid = payments.get(t.id) || [],
        rent = monthlyRent(t),
        sum = Math.round(paid.reduce((n, x) => n + x.amount, 0) * 100) / 100,
        due = dueDate(t, month);
      return {
        id: t.id,
        address: t.property.address,
        tenants: (t.detail?.tenants || []).map(x => x.contactDetails?.fullname).filter(Boolean),
        rent,
        due,
        paid: sum,
        payments: paid,
        status: sum >= rent && sum > 0 ? 'paid' : sum > 0 ? 'part' : due < today() ? 'none' : 'due',
      };
    })
    .sort((a, b) => a.due.localeCompare(b.due) || a.id - b.id);
  return { month, rows, total: rows.reduce((n, r) => n + r.rent, 0), received: rows.reduce((n, r) => n + r.paid, 0) };
}

export function rentRoutes(app) {
  app.get('/api/rent', (req, res) => {
    const month = req.query.month || today().slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail(400, 'Month is not valid');
    res.json(rentMonth(month));
  });
}
