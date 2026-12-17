import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { repo } from './db.js';
import { seed } from './seed.js';
import { authMiddleware, authRoutes, requireRole } from './auth.js';
import tenantRoutes from './routes/tenant.js';
import landlordRoutes from './routes/landlord.js';

seed();
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(authMiddleware);
authRoutes(app);
app.use('/api/tenant', requireRole('tenant'), tenantRoutes);
app.use('/api/landlord', requireRole('landlord'), landlordRoutes);
// everything below is the agent (company) API: other account types get 403
app.use('/api', requireRole('agent'));

// ---- Aggregates (mirrors goodlord /agent-home/* endpoints) ----
app.get('/api/session', (req, res) => res.json(repo.kvGet('session')));
app.get('/api/kv/:key', (req, res) => res.json(repo.kvGet(req.params.key)));
app.put('/api/kv/:key', (req, res) => { repo.kvSet(req.params.key, { ...(repo.kvGet(req.params.key) || {}), ...req.body }); res.json(repo.kvGet(req.params.key)); });

app.get('/api/dashboard', (req, res) => {
  const ts = repo.all('tenancies');
  const open = ts.filter(t => t.tenancy.stage !== 6); // 6 = complete
  const byStage = s => open.filter(t => t.tenancy.stage === s);
  const in60 = Date.now() + 60 * 864e5;
  res.json({
    statistics: repo.kvGet('statistics'),
    certStats: repo.kvGet('cert_stats'),
    endingSoon: ts.filter(t => t.tenancy.tenancyEndDate && new Date(t.tenancy.tenancyEndDate) <= in60 && new Date(t.tenancy.tenancyEndDate) >= Date.now()).length,
    counts: repo.kvGet('tenancy_counts'),
    // real stage lists captured from /agent-home/tenancy-list/* (fallback: derived from stage numbers)
    stages: {
      drafts: repo.kvGet('tl_drafts') || byStage(1), signup: repo.kvGet('tl_signup') || byStage(2),
      referencing: repo.kvGet('tl_referencing') || byStage(3), finalSigning: repo.kvGet('tl_final') || byStage(5),
      guarantors: repo.kvGet('tl_guarantors') || [],
    },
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
    claims: repo.count('claims'), products: repo.kvGet('landlord_products') || [] });
});
app.get('/api/certificates-stats', (req, res) => {
  const now = Date.now(), in30 = now + 30 * 864e5; const all = repo.all('certificates');
  const st = c => !c.certificateExpiresAt ? 'missing' : new Date(c.certificateExpiresAt) < now ? 'expired' : new Date(c.certificateExpiresAt) < in30 ? 'expiring' : 'ok';
  const c = all.reduce((a, x) => ({ ...a, [st(x)]: (a[st(x)] || 0) + 1 }), {});
  res.json({ ...c, propertiesMissing: new Set(all.filter(x => st(x) === 'missing').map(x => x.propertyId)).size });
});
// CSV export of tenancy + property data (Manage branch > Export data)
app.get('/api/export/tenancies.csv', (req, res) => {
  const rows = repo.all('tenancies').map(t => [t.id, t.tenancy.type, t.tenancy.startDate, t.tenancy.endDate || '', t.tenancy.stage, Object.values(t.property.address).filter(Boolean).join(' '),
    (t.detail?.tenants || []).map(x => x.contactDetails?.fullname).join('; '), (t.detail?.main?.monthlyRentalAmount?.amount ?? 0) / 100]);
  const csv = [['tenancy_id', 'type', 'start', 'end', 'stage', 'property', 'tenants', 'monthly_rent'], ...rows].map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  res.setHeader('content-type', 'text/csv'); res.setHeader('content-disposition', 'attachment; filename=tenancies.csv'); res.send(csv);
});

// ---- Generic CRUD for every resource ----
app.get('/api/:resource', (req, res) => {
  const { q, limit, offset, sort, ...where } = req.query;
  res.json(repo.list(req.params.resource, { q, limit, offset, sort, where }));
});
app.get('/api/:resource/:id', (req, res) => { const r = repo.get(req.params.resource, req.params.id); r ? res.json(r) : res.status(404).json({ error: 'not found' }); });
app.post('/api/:resource', (req, res) => res.status(201).json(repo.create(req.params.resource, req.body)));
app.put('/api/:resource/:id', (req, res) => { const r = repo.update(req.params.resource, req.params.id, req.body); r ? res.json(r) : res.status(404).json({ error: 'not found' }); });
app.delete('/api/:resource/:id', (req, res) => res.json({ ok: repo.remove(req.params.resource, req.params.id) }));

// production: serve the built frontend (vite build -> dist/) from the same port
const dist = path.resolve(import.meta.dirname, '../dist');
if (fs.existsSync(dist)) app.use(express.static(dist));

app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log('API on http://localhost:' + PORT));
