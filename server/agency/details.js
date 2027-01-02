// One record with everything its page shows (/api/<resource>/:id/full)
import { repo } from '../core/db.js';
import { letterState } from '../letters/letter.js';
import { activeMode } from '../payments/connections.js';
import { paymentsOf } from '../payments/payments.js';
import { portalOf } from '../tenancies/actions.js';
import {
  insuranceOf,
  isActivePolicy,
  landlordsToSign,
  moveInPayment,
  withOccupancy,
  withPolicyStatus,
} from '../tenancies/lifecycle.js';
import { offerStep } from '../tenancies/offers.js';
import { sharesOf } from '../tenancies/people.js';

export function detailRoutes(app) {
  app.get('/api/properties/:id/full', (req, res) => {
    const p = repo.get('properties', req.params.id);
    if (!p) return res.status(404).json({ error: 'not found' });
    res.json({
      ...withOccupancy(p),
      insurance: insuranceOf(p.id),
      landlords: repo.getMany('landlords', p.landlordIds),
      tenancies: repo.getMany('tenancies', p.tenancyIds),
      moves: repo
        .all('moves')
        .filter(m => +m.propertyId === p.id)
        .sort((a, b) => b.moveDate.localeCompare(a.moveDate)),
      applications: repo.all('applications').filter(a => a.propertyId === p.id),
      certificates: repo.all('certificates').filter(c => c.propertyId === p.id),
      rpPolicies: repo
        .all('policies')
        .filter(x => x.propertyId === p.id)
        .map(withPolicyStatus),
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
    const covered = repo
      .all('policies')
      .some(x => isActivePolicy(x) && (x.tenancyId ? +x.tenancyId === t.id : x.propertyId === t.property.id));
    if (t.detail?.main?.addedBy && t.detail.progress && t.tenancy.type !== 'EXTERNAL')
      t.detail.progress = { ...t.detail.progress, landlordOffer: offerStep(t) };
    res.json({
      ...t,
      covered,
      letter: letterState(t),
      rentShares: sharesOf(t),
      portal: portalOf(t),
      moveInPayment: moveInPayment(t),
      onlinePayments: paymentsOf(t.id),
      stripe: activeMode('stripe'),
      landlordsToSign: landlordsToSign(t).map(l => l.id),
      propertyFull: prop,
      landlords: repo.getMany('landlords', prop?.landlordIds),
      moves: repo.all('moves').filter(m => +m.tenancyId === t.id),
    });
  });
}
