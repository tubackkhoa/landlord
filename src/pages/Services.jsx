import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Page, ResourceTable, Badge, Tabs, Button, Card, DataTable } from '../components/ui';
import { api, base, addr, fmtDate, useApi } from '../lib/api';
import { useCrud, actionsCol } from '../components/crud';

export function Applications() {
  const nav = useNavigate();
  const crud = useCrud(), [n, setN] = useState(0);
  return (
    <Page title="Applications" actions={<Button onClick={() => crud.add('applications')}>Send form</Button>}>
      {crud.ui}
      <ResourceTable resource="applications" version={crud.version + n} onRowClick={r => nav(`${base}/agent_manage_property/${r.propertyId}/applications`)} columns={[
        { key: 'a', title: 'Applicant', render: r => <><div>{r.applicantName}</div><div className="sub">{r.applicantEmail}</div></> },
        { key: 'p', title: 'Property address', render: r => addr(r.propertyAddress) },
        { key: 'd', title: 'Date sent', render: r => fmtDate(r.dateFormSent) },
        { key: 's', title: 'Status', render: r => r.applicationIsComplete ? 'Completed' : 'Pending' },
        { key: 'ai', title: 'AI score', render: r => r.analysis?.score ?? '-' },
        { key: 'x', title: 'Application', render: r => <Button variant="ghost" className="btn ghost sm" onClick={async e => { e.stopPropagation(); await api(`/applications/${r.id}`, { method: 'PUT', body: { status: r.status === 'archived' ? 'active' : 'archived' } }); setN(n + 1); }}>{r.status === 'archived' ? 'Unarchive' : 'Archive'}</Button> },
        actionsCol(crud, 'applications'),
      ]} />
    </Page>
  );
}

export function Utilities() {
  const nav = useNavigate();
  const crud = useCrud();
  return (
    <Page title="Utility management dashboard" actions={<Button onClick={() => crud.add('moves')}>Add a move</Button>}>
      {crud.ui}
      <h2 style={{ marginBottom: 14 }}>All moves</h2>
      <ResourceTable resource="moves" version={crud.version} params={{ sort: '-moveDate' }} onRowClick={r => nav(`${base}/agent_manage_property/${r.propertyId}/utilities`)} columns={[
        { key: 'p', title: 'Property', render: r => addr(r.propertyAddress) },
        { key: 't', title: 'Move type', render: r => r.type === 'move-in' ? 'Move in' : 'Move out' },
        { key: 'd', title: 'Date of move', render: r => fmtDate(r.moveDate) },
        { key: 's', title: 'Utility status', render: r => <span>{r.utilityMoves.map(u => <Badge key={u.id} tone={u.status === 'succeeded' ? 'green' : u.status === 'failed' ? 'red' : 'grey'}>{u.type}</Badge>)}</span> },
        { key: 'a', title: 'Action required', render: r => r.meterReadingRequirements?.electricity?.required && !r.meterReadingRequirements.electricity.provided && r.meterReadingRange?.allowed ? <Badge tone="amber">Add meter readings</Badge> : 'No action required' },
        actionsCol(crud, 'moves'),
      ]} />
    </Page>
  );
}

export function Referencing() {
  const { tab } = useParams();
  const [q, setQ] = useState('');
  const TABS = [['open', 'Open'], ['accepted', 'Accepted'], ['sanctions', 'Sanctions'], ['vouch-reports', 'Vouch Reports']];
  return (
    <Page title="Referencing applications" actions={<a>Switch to classic dashboard</a>}>
      <Tabs items={TABS.map(([k, l]) => ({ to: `${base}/standalone-referencing/applications/${k}`, label: l }))} />
      {tab === 'sanctions' ? <Card><p className="muted">No sanctions checks found.</p></Card>
        : tab === 'vouch-reports' ? <Card>
          <p>This search tool allows you to retrieve any reports from your previous Vouch account. Search by applicant first and/or last name, unique Vouch number (VCH number) or email address.</p>
          <input className="input" placeholder="Search Vouch reports…" value={q} onChange={e => setQ(e.target.value)} />
          {q.length > 2 && <VouchResults q={q} />}
        </Card>
          : <ResourceTable key={tab} resource="referencing" params={{ tab, sort: 'moveInDate' }} columns={REF_COLS} />}
    </Page>
  );
}
function VouchResults({ q }) {
  const { data } = useApi('/referencing', { q, limit: 50 });
  return <DataTable rows={data?.results} columns={REF_COLS} empty="No matching reports" />;
}
const REF_COLS = [
  { key: 'p', title: 'Property', render: r => <><div>{addr(r.address)}</div><div className="sub">Move in {fmtDate(r.moveInDate)} · {r.tenancyType}</div></> },
  { key: 'a', title: 'Applicants', render: r => r.applicants.map(a => <div key={a.id}>{a.fullName} <span className="sub">{a.phone} · {a.email}</span></div>) },
  { key: 'o', title: 'Status', render: r => r.outcome ? <Badge tone={r.outcome === 'accepted' ? 'green' : 'amber'}>{r.outcome[0].toUpperCase() + r.outcome.slice(1)}</Badge> : r.applicants.map(a => <div key={a.id}><Badge tone={a.outcome === 'Pass' ? 'green' : 'amber'}>{a.outcome}</Badge></div>) },
  { key: 's', title: 'Identity · Credit · Residential · Income', render: r => r.applicants.map(a => <div key={a.id} className="sub">{(a.sections || []).map(s => `${s.name}: ${s.recommendation}`).join(' · ') || '—'}</div>) },
];
