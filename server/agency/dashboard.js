// Numbers and lists of the agent's home page and of rent protection
import { claimGroup, needsSchedule } from '../../shared/tenancy.js';
import { repo } from '../core/db.js';
import { inUse } from '../records/routes.js';
import { tenantRequests } from '../tenancies/actions.js';
import { coverage, isEndingSoon, paymentDue, withPolicyStatus } from '../tenancies/lifecycle.js';

function certStats() {
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10),
    now = day(0),
    in30 = day(30),
    all = repo.all('certificates').filter(inUse()); // valid until the end of the last day
  const st = c => {
    const d = (c.certificateExpiresAt || '').slice(0, 10);
    return !d ? 'missing' : d < now ? 'expired' : d < in30 ? 'expiring' : 'ok';
  };
  const c = all.reduce((a, x) => ({ ...a, [st(x)]: (a[st(x)] || 0) + 1 }), {});
  return { ...c, propertiesMissing: new Set(all.filter(x => st(x) === 'missing').map(x => x.propertyId)).size };
}

export function dashboardRoutes(app) {
  app.get('/api/dashboard', (req, res) => {
    const ts = repo.all('tenancies').sort((a, b) => a.tenancy.startDate.localeCompare(b.tenancy.startDate));
    const open = ts.filter(t => t.tenancy.stage !== 6); // 6 = complete
    const byStage = (...s) => open.filter(t => s.includes(t.tenancy.stage));
    const certs = certStats();
    const renewals = open.filter(t => t.tenancy.isRenewal).length;
    res.json({
      coverage: coverage(),
      unsignedTerms: repo.all('terms').filter(x => x.status !== 'signed').length,
      requests: tenantRequests(),
      unpaidMoveIns: open.filter(
        t =>
          t.detail?.['move-in-monies/summary']?.outstandingBalance?.amount > 0 ||
          (t.detail?.tenants || []).some(x => paymentDue(t, x)),
      ).length,
      certStats: { expiredCertificatesCount: certs.expired || 0, expiringCertificatesCount: certs.expiring || 0 },
      endingSoon: ts.filter(isEndingSoon).length,
      counts: { all: open.length, renewals, nonRenewals: open.length - renewals },
      stages: {
        drafts: byStage(1),
        signup: byStage(2),
        referencing: byStage(3, 4),
        finalSigning: byStage(5, 7),
        guarantors: ts.filter(t =>
          (t.tenancy.tenants || []).some(
            x => x.needsGuarantor && (x.guarantor ? x.guarantor.stage <= 3 : t.tenancy.stage !== 6),
          ),
        ),
      },
      totals: {
        landlords: repo.count('landlords'),
        properties: repo.count('properties'),
        tenancies: ts.length,
        moves: repo.count('moves'),
      },
    });
  });

  app.get('/api/rent-protection/summary', (req, res) => {
    res.json({
      coverage: coverage(),
      statuses: repo
        .all('policies')
        .map(withPolicyStatus)
        .reduce((a, x) => ({ ...a, [x.policyStatus]: (a[x.policyStatus] || 0) + 1 }), {}),
      claims: repo.count('claims'),
      openClaims: Object.fromEntries(
        [
          ['schedule', needsSchedule],
          ...['review', 'mediation', 'progress'].map(k => [k, c => claimGroup(c) === k]),
        ].map(([k, is]) => [k, repo.all('claims').filter(is).length]),
      ),
    });
  });

  app.get('/api/certificates-stats', (req, res) => res.json(certStats()));
}
