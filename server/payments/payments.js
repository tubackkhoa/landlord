// The move-in payment online, through Stripe's own page. Live: a tenant pays, and once Stripe says it is paid the tenancy counts as paid.
// Test: only an agent can start one, to see how it works. It never changes what a tenancy owes, and tenants don't see it.
// Stripe is asked for the result: when the person comes back, when the agent checks, and every few minutes for the rest.
import { db, origin, repo, runAs, transaction } from '../core/db.js';
import { fail } from '../core/http.js';
import { notifyAgency, tenancyPage } from '../email/notify.js';
import { listAgencies } from '../platform/agencies.js';
import { receiveMoveIn } from '../tenancies/actions.js';
import { tenancyOf } from '../tenancies/find.js';
import { note } from '../tenancies/journal.js';
import { moveInPayment, paymentDue } from '../tenancies/lifecycle.js';
import { activeMode, keyFor } from './connections.js';
import { createCheckout, expireCheckout, getCheckout } from './stripe.js';

const pounds = pence => `£${(pence / 100).toFixed(2)}`;
const STRIPE = { id: null, name: 'Stripe' };
const waiting = "status IN ('open', 'processing')";

export const paymentsOf = id =>
  db
    .prepare(
      'SELECT session, mode, amount, status, problem, started_by, created_at, paid_at FROM checkouts WHERE tenancy_id = ? ORDER BY created_at DESC',
    )
    .all(id);

export const canPayOnline = (t, x) => activeMode('stripe') === 'live' && paymentDue(t, x);

async function start(t, { mode, by, email, back }) {
  await check(t.id); // someone may have paid in the meantime
  t = repo.get('tenancies', t.id);
  const { total } = moveInPayment(t),
    amount = Math.round(total * 100),
    key = keyFor('stripe', mode) || fail(409, 'Online payment is not set up');
  if (t.detail?.moveIn?.receivedAt) fail(409, 'This payment was already received');
  if (!(amount >= 30)) fail(409, 'There is nothing to pay');
  const own = db.prepare(`SELECT * FROM checkouts WHERE tenancy_id = ? AND mode = ? AND ${waiting}`).all(t.id, mode);
  if (own.some(x => x.status === 'processing'))
    fail(409, 'A payment is already on its way. Wait until the bank has confirmed it');
  for (const x of own) {
    await expireCheckout(key, x.session);
    db.prepare("UPDATE checkouts SET status = 'expired' WHERE session = ?").run(x.session);
  } // one open payment page per tenancy, so nobody pays twice
  const s = await createCheckout(key, {
    mode: 'payment',
    adaptive_pricing: { enabled: false },
    /* always pounds, also for a visitor from abroad */ client_reference_id: `tenancy-${t.id}`,
    customer_email: email,
    metadata: { tenancy: t.id },
    success_url: back,
    cancel_url: back,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'gbp',
          unit_amount: amount,
          product_data: {
            name: 'First rent payment and deposit',
            description: `Reference ${t.detail?.main?.standingOrderReference || t.id}`,
          },
        },
      },
    ],
  });
  if (!/^https:\/\//.test(s.url || '')) fail(502, 'Stripe did not open a payment page');
  db.prepare(
    "INSERT INTO checkouts (session, tenancy_id, mode, amount, status, started_by, origin, created_at) VALUES (?, ?, ?, ?, 'open', ?, ?, ?)",
  ).run(s.id, t.id, mode, amount, by, origin(), new Date().toISOString());
  return { url: s.url };
}

function settle(row, s) {
  if (s.payment_status !== 'paid') {
    const status = s.status === 'expired' ? 'expired' : s.status === 'complete' ? 'processing' : 'open';
    if (status !== row.status)
      db.prepare(`UPDATE checkouts SET status = ? WHERE session = ? AND ${waiting}`).run(status, row.session);
    return;
  }
  transaction(() => {
    const t = repo.get('tenancies', row.tenancy_id),
      due = t && Math.round(moveInPayment(t).total * 100);
    const problem =
      s.currency !== 'gbp' || s.amount_total !== row.amount
        ? 'Stripe reports another amount'
        : row.mode === 'test'
          ? null
          : !t
            ? 'The tenancy was deleted'
            : t.detail?.moveIn?.receivedAt
              ? 'The payment was already recorded, so this may have been paid twice'
              : due !== row.amount
                ? `The amount due is now ${pounds(due)}`
                : null;
    if (
      !db
        .prepare(`UPDATE checkouts SET status = 'paid', paid_at = ?, problem = ? WHERE session = ? AND ${waiting}`)
        .run(new Date().toISOString(), problem, row.session).changes
    )
      return; // someone else was first
    if (row.mode === 'test')
      return note(
        row.tenancy_id,
        STRIPE,
        `TEST payment of ${pounds(row.amount)} worked. No money moved and the tenancy is not marked as paid`,
      );
    if (!problem) receiveMoveIn(t, { ...STRIPE, name: `${row.started_by}, online` });
    note(
      row.tenancy_id,
      STRIPE,
      `${row.started_by} paid ${pounds(row.amount)} online${problem ? `. Check this payment: ${problem}` : ''}`,
    );
    notifyAgency(
      problem ? 'Check an online payment' : 'Move-in payment received',
      `${row.started_by} paid ${pounds(row.amount)} online.${problem ? ` ${problem}. Look at it in Stripe.` : ''}`,
      tenancyPage(row.tenancy_id),
    );
  });
}

async function check(tenancyId) {
  for (const row of db
    .prepare(`SELECT * FROM checkouts WHERE ${waiting} ${tenancyId ? 'AND tenancy_id = ?' : ''}`)
    .all(...(tenancyId ? [tenancyId] : []))) {
    const key = keyFor('stripe', row.mode);
    if (key) settle(row, await getCheckout(key, row.session));
  }
}

// ---- tenant: t is their own tenancy, x their row in it (routes/tenant/) ----
export const tenantPays = (t, x) =>
  canPayOnline(t, x)
    ? start(t, {
        mode: 'live',
        by: x.contactDetails?.fullname || 'Tenant',
        email: x.email || undefined,
        back: `${origin()}/#/tenant_contract_signed/${x.id}?payment=back`,
      })
    : fail(409, 'You cannot pay online now');

export const checkPayments = t => check(t.id);

// ---- agent ----
export function paymentRoutes(app) {
  app.post('/api/tenancies/:id/test-payment', async (req, res) => {
    const t = tenancyOf(req);
    if (activeMode('stripe') !== 'test') fail(409, 'Switch Stripe to test first, under Manage branch > Integrations');
    res
      .status(201)
      .json(
        await start(t, { mode: 'test', by: req.user.name, back: `${origin()}/#${tenancyPage(t.id)}?payment=back` }),
      );
  });
  app.post('/api/tenancies/:id/payments/check', async (req, res) => {
    const t = tenancyOf(req);
    await check(t.id);
    res.json(paymentsOf(t.id));
  });
}

// For people who paid and closed the page, and for banks that need longer
export function watchPayments() {
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      for (const a of listAgencies().filter(a => a.active))
        for (const { tenancy_id: id, origin: site } of runAs(a, '', () =>
          db.prepare(`SELECT DISTINCT tenancy_id, origin FROM checkouts WHERE ${waiting}`).all(),
        ))
          await runAs(a, site, () => check(id)).catch(e => console.error('checking a payment failed:', e.message));
    } catch (e) {
      console.error('checking payments failed:', e.message);
    } finally {
      busy = false;
    }
  }, 5 * 60e3).unref();
}
