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
import { applicationRoutes, publicForm } from './apply.js';
import { crudRoutes, inUse, isEmail, tx } from './crud.js';
import { claimGroup, needsSchedule } from '../src/lib/tenancy.js';
import { coverage, insuranceOf, isActivePolicy, isEndingSoon, withOccupancy, withPolicyStatus } from './lifecycle.js';
import { log } from './audit.js';
import { productRoutes } from './products.js';
import { documentRoutes } from './documents.js';
import { landlordsToSign, moveInPayment, paymentDue } from './lifecycle.js';
import { rentRoutes } from './rent.js';
import { letterRoutes, letterState } from './letters.js';
import { offerRoutes, offerStep } from './offers.js';
import { peopleRoutes, sharesOf } from './tenancy-people.js';
import { refereeForm, referenceRoutes } from './references.js';
import { referenceAppRoutes } from './reference-apps.js';
import { askRoutes } from './ask.js';
import { activeMode, connectionRoutes } from './connections.js';
import { testServiceRoutes } from './test-services.js';
import { paymentRoutes, paymentsOf, watchPayments } from './payments.js';
import { portalOf, tenancyActions, tenantRequests } from './tenancy-actions.js';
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
publicForm(app);
refereeForm(app);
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
app.get('/api/kv/company', (req, res) => res.json(repo.kvGet('company')));
// Company profile: its name is on every email, and the bank account is where rent goes, so only admins change it
const bad = message => { throw Object.assign(new Error(message), { status: 400 }); };
const texts = (o, labels) => {
  if (o == null || typeof o !== 'object' || Array.isArray(o)) bad('Send an object');
  return Object.fromEntries(Object.entries(labels).filter(([k]) => k in o).map(([k, label]) => { const v = o[k]; if (v != null && typeof v !== 'string') bad(`${label} must be text`); const s = (v || '').trim(); if (s.length > 200) bad(`${label} is too long`); return [k, s]; }));
};
app.put('/api/kv/company', tx((req, ctx) => {
  if (!req.user.isAdmin) throw Object.assign(new Error('Only an agency admin can change the company details'), { status: 403 });
  const b = req.body || {}, cur = repo.kvGet('company') || {};
  const own = texts(b, { name: 'Company name', registeredName: 'Registered company name', phone: 'Phone number', email: 'Email', tenancyContactEmail: 'Tenancy contact email', scottishRegistrationNumber: 'Registration number (Scotland)', welshRegistrationNumber: 'Registration number (Wales)' });
  if (own.name === '') bad('Company name is required');
  for (const k of ['email', 'tenancyContactEmail']) if (own[k] && !isEmail(own[k])) bad('Email is not valid');
  const address = 'address' in b ? texts(b.address, { line1: 'Address line 1', line2: 'Address line 2', line3: 'Town or city', postcode: 'Postcode' }) : {}, bankAccount = 'bankAccount' in b ? texts(b.bankAccount, { accountName: 'Bank account name', accountNumber: 'Bank account number', accountSortCode: 'Sort code' }) : {};
  repo.kvSet('company', { ...cur, ...own, address: { ...cur.address, ...address }, bankAccount: { ...cur.bankAccount, ...bankAccount } });
  const bank = Object.keys(bankAccount).some(k => bankAccount[k] !== (cur.bankAccount?.[k] || ''));
  log(ctx.user, bank ? 'changed the client bank account' : 'changed the company details'); return repo.kvGet('company');
}));

app.get('/api/dashboard', (req, res) => {
  const ts = repo.all('tenancies').sort((a, b) => a.tenancy.startDate.localeCompare(b.tenancy.startDate));
  const open = ts.filter(t => t.tenancy.stage !== 6); // 6 = complete
  const byStage = (...s) => open.filter(t => s.includes(t.tenancy.stage));
  const certs = certStats();
  const renewals = open.filter(t => t.tenancy.isRenewal).length;
  res.json({
    coverage: coverage(), unsignedTerms: repo.all('terms').filter(x => x.status !== 'signed').length, requests: tenantRequests(),
    unpaidMoveIns: open.filter(t => t.detail?.['move-in-monies/summary']?.outstandingBalance?.amount > 0 || (t.detail?.tenants || []).some(x => paymentDue(t, x))).length,
    certStats: { expiredCertificatesCount: certs.expired || 0, expiringCertificatesCount: certs.expiring || 0 },
    endingSoon: ts.filter(isEndingSoon).length,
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
    ...withOccupancy(p), insurance: insuranceOf(p.id),
    landlords: repo.getMany('landlords', p.landlordIds),
    tenancies: repo.getMany('tenancies', p.tenancyIds),
    moves: repo.all('moves').filter(m => +m.propertyId === p.id).sort((a, b) => b.moveDate.localeCompare(a.moveDate)),
    applications: repo.all('applications').filter(a => a.propertyId === p.id),
    certificates: repo.all('certificates').filter(c => c.propertyId === p.id),
    rpPolicies: repo.all('policies').filter(x => x.propertyId === p.id).map(withPolicyStatus),
    terms: repo.all('terms').filter(x => x.propertyId === p.id),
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
  const covered = repo.all('policies').some(x => isActivePolicy(x) && (x.tenancyId ? +x.tenancyId === t.id : x.propertyId === t.property.id));
  if (t.detail?.main?.addedBy && t.detail.progress && t.tenancy.type !== 'EXTERNAL') t.detail.progress = { ...t.detail.progress, landlordOffer: offerStep(t) };
  res.json({ ...t, covered, letter: letterState(t), rentShares: sharesOf(t), portal: portalOf(t), moveInPayment: moveInPayment(t), onlinePayments: paymentsOf(t.id), stripe: activeMode('stripe'), landlordsToSign: landlordsToSign(t).map(l => l.id), propertyFull: prop, landlords: repo.getMany('landlords', prop?.landlordIds), moves: repo.all('moves').filter(m => +m.tenancyId === t.id) });
});

app.get('/api/rent-protection/summary', (req, res) => {
  res.json({ coverage: coverage(),
    statuses: repo.all('policies').map(withPolicyStatus).reduce((a, x) => ({ ...a, [x.policyStatus]: (a[x.policyStatus] || 0) + 1 }), {}),
    claims: repo.count('claims'), openClaims: Object.fromEntries([['schedule', needsSchedule], ...['review', 'mediation', 'progress'].map(k => [k, c => claimGroup(c) === k])].map(([k, is]) => [k, repo.all('claims').filter(is).length])) });
});
function certStats() {
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), now = day(0), in30 = day(30), all = repo.all('certificates').filter(inUse()); // valid until the end of the last day
  const st = c => { const d = (c.certificateExpiresAt || '').slice(0, 10); return !d ? 'missing' : d < now ? 'expired' : d < in30 ? 'expiring' : 'ok'; };
  const c = all.reduce((a, x) => ({ ...a, [st(x)]: (a[st(x)] || 0) + 1 }), {});
  return { ...c, propertiesMissing: new Set(all.filter(x => st(x) === 'missing').map(x => x.propertyId)).size };
}
app.get('/api/certificates-stats', (req, res) => res.json(certStats()));
productRoutes(app);
rentRoutes(app);
documentRoutes(app);
tenancyActions(app);
letterRoutes(app);
offerRoutes(app);
peopleRoutes(app);
referenceRoutes(app);
referenceAppRoutes(app);
askRoutes(app);
connectionRoutes(app);
testServiceRoutes(app);
paymentRoutes(app);
applicationRoutes(app);
const sendCsv = (res, name, rows) => {
  const cell = v => { v = String(v ?? ''); if (/^[=+@\-]/.test(v) && isNaN(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; }; // ' stops spreadsheets running text as a formula
  res.setHeader('content-type', 'text/csv; charset=utf-8'); res.setHeader('content-disposition', `attachment; filename=${name}`); res.send(rows.map(r => r.map(cell).join(',')).join('\n'));
};
app.get('/api/export/claims.csv', (req, res) => sendCsv(res, 'claims.csv', [['claim_id', 'policy', 'property', 'claim_date', 'status', 'rent_schedule', 'amount', 'paid_to_date', 'last_payment', 'notes'],
  ...repo.all('claims').map(c => [c.id, c.policyReference, c.address, c.date, c.status, c.rentSchedule, c.amount, c.paid || 0, c.paidDate || '', c.notes])]));
// CSV export of tenancy + property data (Manage branch > Export data)
app.get('/api/export/tenancies.csv', (req, res) => {
  const rows = repo.all('tenancies').map(t => [t.id, t.tenancy.type, t.tenancy.startDate, t.tenancy.tenancyEndDate || t.tenancy.endDate || '', t.tenancy.stage, Object.values(t.property.address).filter(Boolean).join(' '),
    (t.detail?.tenants || []).map(x => x.contactDetails?.fullname).join('; '), (t.detail?.main?.monthlyRentalAmount?.amount ?? 0) / 100]);
  sendCsv(res, 'tenancies.csv', [['tenancy_id', 'type', 'start', 'end', 'stage', 'property', 'tenants', 'monthly_rent'], ...rows]);
});

// ---- CRUD for every resource + documents (rules in crud.js) ----
accessRoutes(app); // sign-in requests, before the generic /api/:resource
mailRoutes(app);
crudRoutes(app);

app.use((req, res) => res.status(404).json({ error: 'not found' }));
app.use((err, req, res, next) => {
  if (!err.status) console.error(req.method, req.path, err); // a bug: details go to the log, not to the visitor
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong. Please try again.' });
});
watchPayments();
const PORT = process.env.PORT || 3001; // production also sets HOST=127.0.0.1, so only the proxy can reach the app
app.listen(PORT, process.env.HOST, () => console.log('listening on port ' + PORT));
