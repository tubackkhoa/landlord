import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FaFileSignature, FaAward, FaPoundSign, FaBolt, FaFire, FaTint, FaHome, FaPlusCircle } from 'react-icons/fa';
import { Page, Card, DataTable, Button } from '../components/ui';
import { AccessRequests } from './AccessRequests';
import { useApi, base, fmtDate, addr, TENANCY_TYPES, STAGES } from '../lib/api';

const STAGE_TABS = [
  ['drafts', 'Drafts', 'A tenancy has been created but the tenants have either not yet been added or contacted.'],
  ['signup', 'Sign up', 'Tenants have been invited and are completing their sign up.'],
  ['referencing', 'Referencing', 'Tenants are being referenced.'],
  ['finalSigning', 'Final signing', 'Waiting for contracts to be signed.'],
  ['guarantors', 'Guarantors', 'Tenants who need a guarantor to complete.'],
];
// rows come either as search/tenancy shape {tenancy, property} or agent-home list shape {id, stage, property:{address:{line1}}}
const T = r => r.tenancy || r;

export default function Home() {
  const { data: d } = useApi('/dashboard');
  const { data: session } = useApi('/session');
  const [stage, setStage] = useState('drafts');
  const nav = useNavigate();
  if (!d) return <Page><p>Loading…</p></Page>;
  const pct = d.statistics?.rpiActiveInsurancePercentage ?? 0;
  const reminders = [
    [FaFileSignature, '#3a9b88', d.statistics?.unsignedTermsOfBusinessCount, 'Unsigned Terms of Business', `${base}/terms-of-business`],
    [FaAward, '#d33', d.certStats?.expiredCertificatesCount, 'Expired certificates', `${base}/property-certificates`],
    [FaAward, '#e8a33d', d.certStats?.expiringCertificatesCount, 'Expiring in < 30 days', `${base}/property-certificates`],
    [FaPoundSign, '#3a9b88', 0, 'Assured Tenancies with outstanding move in payments', `${base}/tenancies/all`],
  ];
  const rows = d.stages[stage] || [];
  return (
    <Page>
      <h1>Hello, {session?.user?.forename?.trim() || 'there'}</h1>
      <p style={{ fontSize: 18, margin: '0 0 24px' }}>You're logged in to <b>{session?.company?.name}</b></p>
      <hr style={{ border: 0, borderTop: '1px solid #dde', marginBottom: 28 }} />
      <AccessRequests />

      <Card className="hero">
        <div>
          <h2><FaHome /> Rental property registration is here. We're here to help.</h2>
          <p>Our new tools to simplify registration and reduce admin are expected to be available by the end of January, ahead of the West Midlands registration deadline on 14 March. In the meantime, get your agency register ready with our free guidance, shareable landlord resources and webinar recordings.</p>
          <a href="https://info.goodlord.co/hub" target="_blank" rel="noreferrer"><Button>Explore the information hub</Button></a>
        </div>
        <div className="art" />
      </Card>

      <div className="grid c3">
        <Card title="Important Reminders">
          {reminders.map(([Icon, color, n, label, to]) => (
            <div className="reminder" key={label}><Icon color={color} size={20} /><b>{n ?? 0}</b><span>{label}</span><Link to={to}>View</Link></div>
          ))}
        </Card>
        <Card title="Rent Protection Insurance">
          <div style={{ display: 'flex', alignItems: 'center', gap: 24, padding: '20px 0' }}>
            <div className="donut" style={{ background: `conic-gradient(var(--navy) ${pct * 3.6}deg, #e8e8ea 0)` }}><div>{Math.round(pct)}%</div></div>
            <p style={{ fontSize: 18 }}>% of your properties with <Link to={`${base}/rent-protection`}>active policies</Link></p>
          </div>
          <Button variant="outline" style={{ width: '100%' }} onClick={() => nav(`${base}/rent-protection`)}><FaPlusCircle /> Add Rent Protection Insurance</Button>
        </Card>
        <Card title="Tenancies ending soon">
          <div style={{ display: 'flex', gap: 16, color: '#444', margin: '14px 0' }}><span><FaBolt /> Electricity</span><span><FaFire /> Gas</span><span><FaTint /> Water</span><span><FaHome /> Council</span></div>
          <p style={{ fontSize: 18 }}><b>{d.endingSoon}</b> ending within 60 days</p>
          <h3>You add a move out, we'll do the rest</h3>
          <p className="muted">We'll update energy, water and council tax bills during the void period. Ahead of the new tenancy starting, we'll also manage the utility admin.</p>
          <Button variant="outline" style={{ width: '100%' }} onClick={() => nav(`${base}/utility-management`)}>View tenancies ending soon</Button>
        </Card>
      </div>

      <p className="muted" style={{ textAlign: 'right' }}>Looking for completed tenancies? Find them on the <Link to={`${base}/tenancies/all`}>Tenancies page</Link>.</p>
      <Card title={`Open applications`} extra={<span className="muted">All ({d.counts?.all}) · Renewals ({d.counts?.renewals}) · New ({d.counts?.nonRenewals})</span>}>
        <div className="stat-tabs">
          {STAGE_TABS.map(([k, label]) => <button key={k} className={stage === k ? 'active' : ''} onClick={() => setStage(k)}>{label}<b>{d.stages[k]?.length ?? 0}</b></button>)}
        </div>
        <p className="muted">{STAGE_TABS.find(s => s[0] === stage)[2]}</p>
        <DataTable rows={rows} empty="There are no tenancies in this stage." onRowClick={r => nav(`${base}/tenancy/${r.id}/overview`)} columns={[
          { key: 'p', title: 'Property', render: r => addr(r.property.address) },
          { key: 's', title: 'Start date', render: r => fmtDate(T(r).startDate) },
          { key: 't', title: 'Type', render: r => TENANCY_TYPES[T(r).type] },
          { key: 'st', title: 'Status', render: r => STAGES[T(r).stage] },
        ]} />
      </Card>
    </Page>
  );
}
