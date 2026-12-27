import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { repo, runAs } from './db.js';
import { siteFor } from './agencies.js';
import { oauthRelay } from './oauth-relay.js';
import { platformApp } from './platform.js';
import { branding, sendLogo } from './branding.js';
import { adminRoutes } from './admin.js';
import { authMiddleware, authRoutes, requireRole } from './auth.js';
import { crudRoutes, CLAIM_STATUS } from './crud.js';
import { accessRoutes } from './access.js';
import { mailRoutes } from './mail.js';
import tenantRoutes from './routes/tenant.js';
import landlordRoutes from './routes/landlord.js';

const app = express();
app.set('trust proxy', 'loopback'); // behind Caddy: req.secure / req.protocol follow X-Forwarded-Proto
app.use(oauthRelay);
// Which site is this? The platform (smartprop.ai), an agency (<subdomain>.smartprop.ai), or nothing: not found.
const notFound = fs.readFileSync(path.join(import.meta.dirname, 'not-found.html'), 'utf8');
app.use((req, res, next) => {
  req.site = siteFor(req.headers.host);
  if (req.site.kind === 'unknown') return req.path.startsWith('/api/') ? res.status(404).json({ error: 'not found' }) : res.status(404).type('html').send(notFound);
  // other subdomains are "same site" to browsers, so cookies alone don't prove a change was made from this one
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin && new URL(req.headers.origin, 'http://x').host !== req.headers.host) return res.status(403).json({ error: 'wrong origin' });
  next();
});
app.get('/api/context', (req, res) => { const a = req.site.agency; res.json({ kind: req.site.kind, ...(a && { agency: { name: a.name, subdomain: a.subdomain, ...runAs(a, '', branding) } }) }); });
const pages = express.static(path.resolve(import.meta.dirname, '../dist'), { index: false });
const page = (req, res) => res.sendFile(path.resolve(import.meta.dirname, '../dist/index.html'));
app.use((req, res, next) => (req.path.startsWith('/api/') ? next() : pages(req, res, next))); // no agency data in these
app.get(['/admin', '/admin/'], page);
app.use((req, res, next) => (req.site.kind === 'platform' ? platformApp(req, res, next) : next()));
app.get('/', page);
app.get('/api/logo', (req, res) => runAs(req.site.agency, '', () => sendLogo(req, res)));

// ---- From here on everything belongs to one agency: db and repo use its own database ----
const asAgency = (req, res, next) => runAs(req.site.agency, `${req.protocol}://${req.headers.host}`, next);
app.use(asAgency);
app.use(authMiddleware);
const smallBody = express.json({ limit: '100kb' }), uploadBody = express.json({ limit: '15mb' }); // uploads only once signed in
app.use((req, res, next) => (req.role ? uploadBody : smallBody)(req, res, next));
app.use(asAgency); // again, because reading the body can lose it
authRoutes(app);
app.use('/api/tenant', requireRole('tenant'), tenantRoutes);
app.use('/api/landlord', requireRole('landlord'), landlordRoutes);
// everything below is the agent (company) API: other account types get 403
app.use('/api', requireRole('agent'));
app.use('/api', (req, res, next) => (req.user.mustChangePassword ? res.status(403).json({ error: 'Choose a new password first' }) : next()));
adminRoutes(app); // accounts, for the agency's admins

// ---- Aggregates (mirrors goodlord /agent-home/* endpoints) ----
app.get('/api/session', (req, res) => {
  const { name, email, firstName } = req.user, c = repo.kvGet('company') || {};
  res.json({ userRoleGroup: req.user.isAdmin ? 'Agency admin' : 'Agent', user: { fullname: name, forename: firstName, email }, company: { id: c.id, name: c.name } });
});
app.get('/api/kv/:key', (req, res) => res.json(repo.kvGet(req.params.key)));
app.put('/api/kv/company', (req, res) => {
  const pick = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => ['name', 'registeredName', 'phone', 'email', 'tenancyContactEmail', 'address', 'bankAccount'].includes(k)));
  const cur = repo.kvGet('company') || {}; if ('name' in pick && !pick.name?.trim()) return res.status(400).json({ error: 'Company name is required' });
  repo.kvSet('company', { ...cur, ...pick, address: { ...cur.address, ...pick.address }, bankAccount: { ...cur.bankAccount, ...pick.bankAccount } }); res.json(repo.kvGet('company'));
});

app.get('/api/dashboard', (req, res) => {
  const ts = repo.all('tenancies').sort((a, b) => a.tenancy.startDate.localeCompare(b.tenancy.startDate));
  const open = ts.filter(t => t.tenancy.stage !== 6); // 6 = complete
  const byStage = (...s) => open.filter(t => s.includes(t.tenancy.stage));
  const in60 = Date.now() + 60 * 864e5, certs = certStats();
  const renewals = open.filter(t => t.tenancy.isRenewal).length;
  res.json({
    statistics: repo.kvGet('statistics'),
    certStats: { expiredCertificatesCount: certs.expired || 0, expiringCertificatesCount: certs.expiring || 0 },
    endingSoon: ts.filter(t => t.tenancy.tenancyEndDate && new Date(t.tenancy.tenancyEndDate) <= in60 && new Date(t.tenancy.tenancyEndDate) >= Date.now()).length,
    counts: { all: open.length, renewals, nonRenewals: open.length - renewals },
    stages: { drafts: byStage(1), signup: byStage(2), referencing: byStage(3, 4), finalSigning: byStage(5, 7),
      guarantors: ts.filter(t => (t.tenancy.tenants || []).some(x => x.needsGuarantor && (x.guarantor ? x.guarantor.stage <= 3 : t.tenancy.stage !== 6))) },
    totals: { landlords: repo.count('landlords'), properties: repo.count('properties'), tenancies: ts.length, moves: repo.count('moves') },
  });
});

// Property detail with joins (landlords, tenancies, moves, applications)
app.get('/api/properties/:id/full', (req, res) => {
  const p = repo.get('properties', req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  res.json({
    ...p,
    landlords: repo.getMany('landlords', p.landlordIds),
    tenancies: repo.getMany('tenancies', p.tenancyIds),
    moves: repo.all('moves').filter(m => +m.propertyId === p.id).sort((a, b) => b.moveDate.localeCompare(a.moveDate)),
    applications: repo.all('applications').filter(a => a.propertyId === p.id),
    certificates: repo.all('certificates').filter(c => c.propertyId === p.id),
    rpPolicies: repo.all('policies').filter(x => x.propertyId === p.id),
  });
});
app.get('/api/landlords/:id/full', (req, res) => {
  const l = repo.get('landlords', req.params.id);
  if (!l) return res.status(404).json({ error: 'not found' });
  res.json({ ...l, properties: repo.getMany('properties', l.propertyIds) });
});
app.get('/api/tenancies/:id/full', (req, res) => {
  const t = repo.get('tenancies', req.params.id);
  if (!t) return res.status(404).json({ error: 'not found' });
  const prop = repo.get('properties', t.property.id);
  res.json({ ...t, propertyFull: prop, landlords: repo.getMany('landlords', prop?.landlordIds), moves: repo.all('moves').filter(m => +m.tenancyId === t.id) });
});

app.get('/api/rent-protection/summary', (req, res) => {
  const props = repo.all('properties').filter(p => !p.archived);
  const covered = new Set(repo.all('policies').filter(x => x.policyStatus === 'approved').map(x => x.propertyId));
  // prefer the platform's own figure (its denominator isn't derivable from captured data)
  res.json({ coverage: repo.kvGet('statistics')?.rpiActiveInsurancePercentage ?? (props.length ? (100 * props.filter(p => covered.has(p.id)).length / props.length) : 0),
    statuses: repo.all('policies').reduce((a, x) => ({ ...a, [x.policyStatus]: (a[x.policyStatus] || 0) + 1 }), {}),
    claims: repo.count('claims'), claimStatuses: Object.fromEntries(CLAIM_STATUS.map(k => [k, repo.all('claims').filter(c => c.status === k).length])), products: repo.kvGet('landlord_products') || [] });
});
function certStats() {
  const now = Date.now(), in30 = now + 30 * 864e5; const all = repo.all('certificates');
  const st = c => !c.certificateExpiresAt ? 'missing' : new Date(c.certificateExpiresAt) < now ? 'expired' : new Date(c.certificateExpiresAt) < in30 ? 'expiring' : 'ok';
  const c = all.reduce((a, x) => ({ ...a, [st(x)]: (a[st(x)] || 0) + 1 }), {});
  return { ...c, propertiesMissing: new Set(all.filter(x => st(x) === 'missing').map(x => x.propertyId)).size };
}
app.get('/api/certificates-stats', (req, res) => res.json(certStats()));
// Landlord price per rent protection product (pounds, empty = not set)
app.put('/api/rent-protection/products/:i/price', (req, res) => {
  const list = repo.kvGet('landlord_products') || [], p = list[req.params.i], v = req.body?.price;
  if (!p) return res.status(404).json({ error: 'not found' });
  if (v !== '' && v != null && !(+v >= 0)) return res.status(400).json({ error: 'Price must be a number' });
  p.price = v === '' || v == null ? null : { currency: 'GBP', amount: Math.round(v * 100) };
  repo.kvSet('landlord_products', list); res.json(p);
});
const sendCsv = (res, name, rows) => {
  const cell = v => { v = String(v ?? ''); if (/^[=+@\-]/.test(v) && isNaN(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; }; // ' stops spreadsheets running text as a formula
  res.setHeader('content-type', 'text/csv; charset=utf-8'); res.setHeader('content-disposition', `attachment; filename=${name}`); res.send(rows.map(r => r.map(cell).join(',')).join('\n'));
};
app.get('/api/export/claims.csv', (req, res) => sendCsv(res, 'claims.csv', [['claim_id', 'policy', 'property', 'claim_date', 'status', 'rent_schedule', 'amount', 'notes'],
  ...repo.all('claims').map(c => [c.id, c.policyReference, c.address, c.date, c.status, c.rentSchedule, c.amount, c.notes])]));
// CSV export of tenancy + property data (Manage branch > Export data)
app.get('/api/export/tenancies.csv', (req, res) => {
  const rows = repo.all('tenancies').map(t => [t.id, t.tenancy.type, t.tenancy.startDate, t.tenancy.endDate || '', t.tenancy.stage, Object.values(t.property.address).filter(Boolean).join(' '),
    (t.detail?.tenants || []).map(x => x.contactDetails?.fullname).join('; '), (t.detail?.main?.monthlyRentalAmount?.amount ?? 0) / 100]);
  sendCsv(res, 'tenancies.csv', [['tenancy_id', 'type', 'start', 'end', 'stage', 'property', 'tenants', 'monthly_rent'], ...rows]);
});

// ---- CRUD for every resource + documents (rules in crud.js) ----
accessRoutes(app); // sign-in requests, before the generic /api/:resource
mailRoutes(app);
crudRoutes(app);

app.use((req, res) => res.status(404).json({ error: 'not found' }));
app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
const PORT = process.env.PORT || 3001; // production also sets HOST=127.0.0.1, so only the proxy can reach the app
app.listen(PORT, process.env.HOST, () => console.log('listening on port ' + PORT));
