import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FaAward, FaFileSignature, FaPlusCircle, FaPoundSign } from 'react-icons/fa';
import { Button, Card, DataTable, Loading, Page } from '../components/ui';
import { addr, api, base, fmtDate, STAGES, TENANCY_TYPES, useApi } from '../lib/api';
import { AccessRequests } from './AccessRequests';

const STAGE_TABS = [
  ['drafts', 'Drafts', 'A tenancy has been created but the tenants have either not yet been added or contacted.'],
  ['signup', 'Sign up', 'Tenants have been invited and are completing their sign up.'],
  ['referencing', 'Referencing', 'Tenants are being referenced.'],
  ['finalSigning', 'Final signing', 'Waiting for contracts to be signed.'],
  ['guarantors', 'Guarantors', 'Tenants who need a guarantor to complete.'],
];

// rows come either as search/tenancy shape {tenancy, property} or agent-home list shape {id, stage, property:{address:{line1}}}
const T = r => r.tenancy || r;

const ASKED = {
  guarantor: () => 'suggested a guarantor',
  deletion: () => 'asked to have their account and data deleted',
  references: () => 'sent a reference form for you to check',
  deposit: r =>
    `paid a deposit: protect it and tell the tenants how before ${fmtDate(r.until)}, then enter the date on the tenancy`,
};

// What waits for the agent
function TenantRequests({ rows, reload }) {
  const [err, setErr] = useState('');
  if (!rows?.length) return null;
  const close = async r => {
    if (
      !confirm(
        `Close the request of ${r.name}? Do this once you have removed the data you don't have to keep, and told them.`,
      )
    )
      return;
    setErr('');
    try {
      await api(`/tenancies/${r.tenancyId}/tenants/${r.tenantId}/deletion-request`, { method: 'DELETE' });
    } catch (e) {
      setErr(e.message);
    }
    reload();
  };
  return (
    <Card title="Waiting for you">
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      {rows.map(r => (
        <div key={r.type + r.tenancyId + '-' + r.tenantId} className="reminder access-row">
          <span>
            <b>{r.name}</b> {ASKED[r.type](r)}
            <div className="sub">
              {addr(r.address)} · {fmtDate(r.at)}
            </div>
          </span>
          <Link to={`${base}/tenancy/${r.tenancyId}/overview`}>View tenancy</Link>
          {r.type === 'deletion' && (
            <Button variant="outline" onClick={() => close(r)}>
              Mark as done
            </Button>
          )}
        </div>
      ))}
    </Card>
  );
}

export default function Home() {
  const { data: d, error, reload } = useApi('/dashboard');
  const { data: session } = useApi('/session');
  const [stage, setStage] = useState('drafts'),
    [kind, setKind] = useState('all');
  const nav = useNavigate();
  if (!d) return <Loading error={error} reload={reload} />;
  const pct = d.coverage;
  const reminders = [
    [FaFileSignature, '#3a9b88', d.unsignedTerms, 'Unsigned Terms of Business', `${base}/terms-of-business`],
    [FaAward, '#d33', d.certStats?.expiredCertificatesCount, 'Expired certificates', `${base}/property-certificates`],
    [
      FaAward,
      '#e8a33d',
      d.certStats?.expiringCertificatesCount,
      'Expiring in < 30 days',
      `${base}/property-certificates`,
    ],
    [
      FaPoundSign,
      '#3a9b88',
      d.unpaidMoveIns,
      'Open tenancies with outstanding move in payments',
      `${base}/tenancies/open`,
    ],
  ];
  const chosen = list => (list || []).filter(r => kind === 'all' || !!T(r).isRenewal === (kind === 'renewals')),
    rows = chosen(d.stages[stage]);
  return (
    <Page>
      <h1>Hello, {session?.user?.forename?.trim() || 'there'}</h1>
      <p style={{ fontSize: 18, margin: '0 0 24px' }}>
        You're logged in to <b>{session?.company?.name}</b>
      </p>
      <hr style={{ border: 0, borderTop: '1px solid #dde', marginBottom: 28 }} />
      <AccessRequests onApproved={reload} />
      <TenantRequests rows={d.requests} reload={reload} />

      <div className="grid c3">
        <Card title="Important Reminders">
          {reminders.map(([Icon, color, n, label, to]) => (
            <div className="reminder" key={label}>
              <Icon color={color} size={20} />
              <b>{n ?? 0}</b>
              <span>{label}</span>
              <Link to={to}>View</Link>
            </div>
          ))}
        </Card>
        <Card title="Rent Protection Insurance">
          <div style={{ display: 'flex', alignItems: 'center', gap: 24, padding: '20px 0' }}>
            <div className="donut" style={{ background: `conic-gradient(var(--navy) ${pct * 3.6}deg, #e8e8ea 0)` }}>
              <div>{Math.round(pct)}%</div>
            </div>
            <p style={{ fontSize: 18 }}>
              of your properties have <Link to={`${base}/rent-protection`}>active policies</Link>
            </p>
          </div>
          <Button variant="outline" style={{ width: '100%' }} onClick={() => nav(`${base}/rent-protection`)}>
            <FaPlusCircle /> Add Rent Protection Insurance
          </Button>
        </Card>
        <Card title="Tenancies ending soon">
          <p style={{ fontSize: 18 }}>
            <b>{d.endingSoon}</b> ending within 60 days
          </p>
          <p className="muted">
            Add a move out for each one to keep track of the electricity, gas, water and council tax accounts.
          </p>
          <Button variant="outline" style={{ width: '100%' }} onClick={() => nav(`${base}/tenancies/ending`)}>
            View tenancies ending soon
          </Button>
        </Card>
      </div>

      <p className="muted" style={{ textAlign: 'right' }}>
        Looking for completed tenancies? Find them on the <Link to={`${base}/tenancies/all`}>Tenancies page</Link>.
      </p>
      <Card
        title={`Open applications`}
        extra={
          <div className="choice-row" role="radiogroup" aria-label="Kind of application">
            {[
              ['all', 'All', d.counts?.all],
              ['renewals', 'Renewals', d.counts?.renewals],
              ['new', 'New', d.counts?.nonRenewals],
            ].map(([k, l, n]) => (
              <label key={k}>
                <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /> {l} ({n})
              </label>
            ))}
          </div>
        }
      >
        <div className="stat-tabs">
          {STAGE_TABS.map(([k, label]) => (
            <button key={k} className={stage === k ? 'active' : ''} onClick={() => setStage(k)}>
              {label}
              <b>{chosen(d.stages[k]).length}</b>
            </button>
          ))}
        </div>
        <p className="muted">{STAGE_TABS.find(s => s[0] === stage)[2]}</p>
        <DataTable
          rows={rows}
          empty="There are no tenancies in this stage."
          onRowClick={r => nav(`${base}/tenancy/${r.id}/overview`)}
          columns={[
            { key: 'p', title: 'Property', render: r => addr(r.property.address) },
            { key: 's', title: 'Start date', render: r => fmtDate(T(r).startDate) },
            { key: 't', title: 'Type', render: r => TENANCY_TYPES[T(r).type] },
            { key: 'st', title: 'Status', render: r => STAGES[T(r).stage] },
          ]}
        />
      </Card>
    </Page>
  );
}
