// Tenant portal API. Data = captured tenant endpoints (kv 'tenant'), edits stored in kv 'tenant_state'.
import { Router } from 'express';
import { repo } from '../db.js';

const r = Router();
const T = () => repo.kvGet('tenant') || {};
const state = () => repo.kvGet('tenant_state') || {};
const setState = patch => { repo.kvSet('tenant_state', { ...state(), ...patch }); return state(); };
const ep = k => T()[k];

r.get('/me', (req, res) => {
  const s = state();
  const tenant = { ...ep('GET /api/v2/tenant/:n') };
  if (s.phone) tenant.contactDetails = { ...tenant.contactDetails, phone: s.phone };
  const status = structuredClone(ep('GET /api/v2/tenant/:n/tenancy-application/status') || {});
  for (const k of Object.keys(s.application || {})) if (status[k]) status[k].completed = true;
  res.json({
    tenant, status, state: s,
    tenancy: ep('GET /api/v2/tenant/:n/tenancy'),
    tenancies: ep('POST /api/v2/bridge/get_all_user_tenancys')?.data || [],
    summary: ep('GET /api/v2/tenant/:n/tenancy-summary'),
    files: ep('GET /api/v2/tenant/:n/tenancy-files'),
    moveInMonies: ep('GET /api/v2/tenant/:n/move-in-monies/status'),
    agent: ep('GET /api/v2/tenant/:n/agent'),
    deposit: ep('GET /api/v2/tenancy/:n/depositinfo'),
    actions: ep('GET /api/v2/tenant/:n/actions')?.actions || [],
    marketing: s.marketing || ep('GET /api/v2/tenant/:n/tenancy-application/marketing-preferences'),
  });
});
r.get('/broadband', (req, res) => res.json(ep('GET /api/v2/tenant/:n/broadband-offers') || []));
r.put('/phone', (req, res) => res.json(setState({ phone: req.body.phone })));
r.put('/marketing', (req, res) => res.json(setState({ marketing: req.body })));
r.put('/application/:step', (req, res) => res.json(setState({ application: { ...state().application, [req.params.step]: req.body } })));
r.post('/guarantor', (req, res) => res.json(setState({ guarantor: { ...req.body, requestedAt: new Date().toISOString() } })));
r.post('/delete-request', (req, res) => res.json(setState({ deleteRequestedAt: new Date().toISOString() })));
export default r;
