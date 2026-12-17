// Landlord hub API. Data = captured landlord endpoints (kv 'landlord'), edits stored in kv 'landlord_state'.
import { Router } from 'express';
import { repo } from '../db.js';

const r = Router();
const L = () => repo.kvGet('landlord') || {};
const state = () => repo.kvGet('landlord_state') || {};
const setState = patch => { repo.kvSet('landlord_state', { ...state(), ...patch }); return state(); };
const addrText = a => [a.line1, a.line2, a.line3, a.postcode].filter(Boolean).join(' ').toLowerCase();

r.get('/home', (req, res) => {
  const d = L(), s = state();
  const { q = '', company = '', hmo = '' } = req.query;
  const companies = company ? String(company).split(',').map(Number) : null;
  const hmoSet = hmo ? String(hmo).split(',') : null; // 'hmo' | 'nonHmo'
  const properties = d.properties.filter(p =>
    (!q || addrText(p.address).includes(String(q).toLowerCase())) &&
    (!companies || companies.includes(p.company.id)) &&
    (!hmoSet || hmoSet.includes(p.isHmo ? 'hmo' : 'nonHmo')));
  res.json({
    me: d.me, blog: d.blog, companies: d.companies,
    summary: d.summary.results.map(x => ({ ...x, propertyCount: properties.filter(p => p.company.id === x.companyId).length })),
    actions: d.actions.filter(a => !s.signed?.[a.tenancyId]),
    properties,
    settings: { ...d.settings, npsResponse: { shouldShow: s.nps == null } },
  });
});

r.get('/property/:id', (req, res) => {
  const p = L().property?.[req.params.id];
  if (!p) return res.status(404).json({ error: 'property not found' });
  const s = state().property?.[req.params.id] || {};
  res.json({
    ...p,
    llbc: s.llbc ? [s.llbc] : p.llbc,
    insurance: s.llbc ? [{ type: 'buildingsAndContentsInsurance', expiryDate: s.llbc.expiryDate }] : p.insurance,
    safety: p.safety.map(doc => s.safety?.[doc.type] ? { ...doc, ...s.safety[doc.type] } : doc),
    tenancies: p.tenancies.map(t => state().signed?.[t.id] ? { ...t, landlordSignedAt: state().signed[t.id] } : t),
  });
});

const patchProperty = (id, patch) => {
  const all = state().property || {};
  return setState({ property: { ...all, [id]: { ...all[id], ...patch(all[id] || {}) } } }).property[id];
};
// Building & contents insurance answers ("Add/Edit details")
r.put('/property/:id/insurance', (req, res) => {
  const { insuranceInPlace, expiryDate = null, noPolicyReason = null } = req.body || {};
  res.json(patchProperty(req.params.id, () => ({ llbc: { propertyId: +req.params.id, insuranceInPlace: !!insuranceInPlace, expiryDate, noPolicyReason } })));
});
// Safety certificate upload (EPC / gasSafety / eicr): file name + expiry recorded, no binary storage
r.post('/property/:id/safety/:type', (req, res) => {
  const { expiresAt, fileName } = req.body || {};
  res.json(patchProperty(req.params.id, cur => ({ safety: { ...cur.safety, [req.params.type]: { expiresAt, fileName, hasDocument: true, status: 'uploaded', addedAt: new Date().toISOString() } } })));
});
// Action centre: landlord signs the rental contract
r.get('/tenancy/:id', (req, res) => {
  const d = L();
  for (const [pid, p] of Object.entries(d.property || {})) {
    const t = p.tenancies.find(t => t.id === +req.params.id);
    if (t) return res.json({ tenancy: t, property: p.property, signedAt: state().signed?.[t.id] || null, pid });
  }
  res.status(404).json({ error: 'tenancy not found' });
});
r.post('/tenancy/:id/sign', (req, res) => res.json(setState({ signed: { ...state().signed, [req.params.id]: new Date().toISOString() } })));
r.post('/nps', (req, res) => res.json(setState({ nps: req.body?.score ?? 'dismissed' })));
export default r;
