// The web server: which site a request is for, who is asking, and every API in order. index.js starts it.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { branding, sendLogo } from './agency/branding.js';
import { companyRoutes } from './agency/company.js';
import { dashboardRoutes } from './agency/dashboard.js';
import { detailRoutes } from './agency/details.js';
import { exportRoutes } from './agency/exports.js';
import { productRoutes } from './agency/products.js';
import { askRoutes } from './ask/routes.js';
import { accessRoutes } from './auth/access.js';
import { adminRoutes } from './auth/admin.js';
import { authMiddleware, authRoutes, requireRole } from './auth/auth.js';
import { oauthRelay } from './auth/oauth-relay.js';
import { runAs } from './core/db.js';
import { mailRoutes } from './email/routes.js';
import { letterRoutes } from './letters/routes.js';
import { connectionRoutes } from './payments/connections.js';
import { paymentRoutes } from './payments/payments.js';
import { siteFor } from './platform/agencies.js';
import { platformApp } from './platform/routes.js';
import { crudRoutes } from './records/routes.js';
import { refereeForm } from './references/referees.js';
import { referenceRoutes } from './references/routes.js';
import { referenceAppRoutes } from './references/standalone.js';
import landlordRoutes from './routes/landlord/index.js';
import tenantRoutes from './routes/tenant/index.js';
import { tenancyActions } from './tenancies/actions.js';
import { applicationRoutes, publicForm } from './tenancies/apply.js';
import { documentRoutes } from './tenancies/documents.js';
import { offerRoutes } from './tenancies/offers.js';
import { peopleRoutes } from './tenancies/people.js';
import { rentRoutes } from './tenancies/rent.js';
import { testServiceRoutes } from './tenancies/test-services.js';

export const app = express();
app.set('trust proxy', 'loopback'); // behind Caddy: req.secure / req.protocol follow X-Forwarded-Proto
app.use(oauthRelay);

// Which site is this? The platform (smartprop.ai), an agency (<subdomain>.smartprop.ai), or nothing: not found.
const notFound = fs.readFileSync(path.join(import.meta.dirname, 'not-found.html'), 'utf8');
app.use((req, res, next) => {
  req.site = siteFor(req.headers.host);
  if (req.site.kind === 'unknown')
    return req.path.startsWith('/api/')
      ? res.status(404).json({ error: 'not found' })
      : res.status(404).type('html').send(notFound);
  // other subdomains are "same site" to browsers, so cookies alone don't prove a change was made from this one
  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
    req.headers.origin &&
    new URL(req.headers.origin, 'http://x').host !== req.headers.host
  )
    return res.status(403).json({ error: 'wrong origin' });
  next();
});
app.get('/api/context', (req, res) => {
  const a = req.site.agency;
  res.json({
    kind: req.site.kind,
    ...(a && { agency: { name: a.name, subdomain: a.subdomain, ...runAs(a, '', branding) } }),
  });
});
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
const smallBody = express.json({ limit: '100kb' }),
  uploadBody = express.json({ limit: '15mb' }); // uploads only once signed in
app.use((req, res, next) => (req.role ? uploadBody : smallBody)(req, res, next));
app.use(asAgency); // again, because reading the body can lose it
authRoutes(app);
publicForm(app);
refereeForm(app);
app.use('/api/tenant', requireRole('tenant'), tenantRoutes);
app.use('/api/landlord', requireRole('landlord'), landlordRoutes);

// everything below is the agent (company) API: other account types get 403
app.use('/api', requireRole('agent'));
app.use('/api', (req, res, next) =>
  req.user.mustChangePassword ? res.status(403).json({ error: 'Choose a new password first' }) : next(),
);
adminRoutes(app); // accounts, for the agency's admins

companyRoutes(app);
dashboardRoutes(app);
detailRoutes(app);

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

exportRoutes(app);

// ---- CRUD for every resource + documents (rules in records/) ----
accessRoutes(app); // sign-in requests, before the generic /api/:resource
mailRoutes(app);
crudRoutes(app);

app.use((req, res) => res.status(404).json({ error: 'not found' }));
app.use((err, req, res, _next) => {
  if (!err.status) console.error(req.method, req.path, err); // a bug: details go to the log, not to the visitor
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong. Please try again.' });
});
