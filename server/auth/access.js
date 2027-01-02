// Access requests: people who signed in with a social account but match no tenant or landlord record.
// They get no access. An agent approves (new record, or an existing one takes over this email) or declines.
import { db, repo } from '../core/db.js';
import { fail, tx } from '../core/http.js';
import { notifyAgency } from '../email/notify.js';
import { create, update } from '../records/index.js';
import { userFor } from './auth.js';

const MAX_PENDING = 500; // anyone with a Google account can ask, so the list is capped

// Called after a verified social sign-in without a record. Returns the code shown on the sign-in page.
export function requestAccess({ role, email, name, provider }) {
  email = email.trim().toLowerCase();
  const now = new Date().toISOString();
  const old = db.prepare('SELECT * FROM access_requests WHERE role = ? AND email = ?').get(role, email);
  if (old) {
    db.prepare('UPDATE access_requests SET last_at = ? WHERE id = ?').run(now, old.id);
    return old.status === 'declined' ? 'declined' : 'pending';
  }
  if (db.prepare("SELECT count(*) n FROM access_requests WHERE status = 'pending'").get().n >= MAX_PENDING)
    return 'no_account';
  db.prepare(
    'INSERT INTO access_requests (role, email, name, provider, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    role,
    email,
    String(name || '')
      .trim()
      .slice(0, 100),
    provider,
    now,
    now,
  );
  notifyAgency(
    'Someone asked for access',
    `${email} signed in as a ${role}, but matches no ${role} here. Approve or decline them on your home page.`,
  );
  return 'pending';
}

const find = id =>
  (/^\d{1,15}$/.test(id) && db.prepare('SELECT * FROM access_requests WHERE id = ?').get(+id)) ||
  fail(404, 'This request no longer exists');
const drop = id => db.prepare('DELETE FROM access_requests WHERE id = ?').run(id);

function approve(req, ctx) {
  const r = find(req.params.id),
    b = req.body || {};
  let to;
  if (r.role === 'landlord') {
    if (b.landlordId) {
      update('landlords', b.landlordId, { email: r.email }, ctx);
      to = { landlordId: +b.landlordId };
    } else
      to = {
        landlordId: create('landlords', { name: b.name || r.name, email: r.email, phone: b.phone || '' }, ctx).id,
      };
  } else {
    const t =
      (/^\d{1,15}$/.test(String(b.tenancyId ?? '')) && repo.get('tenancies', b.tenancyId)) ||
      fail(400, 'Choose a tenancy');
    const tenants = (t.detail?.tenants || []).map(x => ({ id: x.id }));
    if (b.tenantId) {
      const x = tenants.find(x => x.id === +b.tenantId) || fail(400, 'That tenant is not on this tenancy');
      x.email = r.email;
    } else tenants.push({ forename: b.forename, surname: b.surname, email: r.email, phone: b.phone || '' });
    update('tenancies', t.id, { tenants }, ctx);
    to = { tenancyId: t.id };
  }
  drop(r.id);
  return { ok: true, ...to };
}

export function accessRoutes(app) {
  app.get('/api/access-requests', (req, res) => {
    const rows = db.prepare('SELECT * FROM access_requests ORDER BY status DESC, created_at DESC').all();
    res.json(
      rows.filter(r => {
        if (userFor(r.role, r.email)) {
          drop(r.id);
          return false;
        } // an agent added the record by hand meanwhile
        return !req.query.role || r.role === req.query.role;
      }),
    );
  });
  app.get('/api/options/tenancies', (req, res) =>
    res.json(
      repo
        .all('tenancies')
        .map(t => {
          const a = t.property?.address || {};
          return {
            id: t.id,
            label: `${[a.address1, a.address2, a.city, a.postcode].filter(Boolean).join(', ')} · from ${(t.tenancy.startDate || '').slice(0, 10)}`,
            tenants: (t.detail?.tenants || []).map(x => ({
              id: x.id,
              label: `${x.contactDetails?.fullname} (${x.email})`,
            })),
          };
        })
        .sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true })),
    ),
  );
  app.post('/api/access-requests/:id/approve', tx(approve));
  app.post(
    '/api/access-requests/:id/decline',
    tx(req => {
      db.prepare("UPDATE access_requests SET status = 'declined' WHERE id = ?").run(find(req.params.id).id);
      return { ok: true };
    }),
  );
  app.delete(
    '/api/access-requests/:id',
    tx(req => {
      drop(find(req.params.id).id);
      return { ok: true };
    }),
  );
}
