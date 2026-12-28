import { useNavigate, useParams } from 'react-router-dom';
import { Page, ResourceTable, Badge, Tabs, Button } from '../components/ui';
import { base, addr, fmtDate } from '../lib/api';
import { applicationStatus, useApplicationForms } from '../components/Applications';
import { useCrud, actionsCol } from '../components/crud';

export function Applications() {
  const nav = useNavigate();
  const crud = useCrud((mode, r) => mode === 'add' && r.token && forms.send(r));
  const forms = useApplicationForms(crud);
  return (
    <Page title="Applications" actions={<Button onClick={() => crud.add('applications')}>Add application</Button>}>
      {crud.ui}{forms.ui}
      <ResourceTable resource="applications" version={crud.version} onRowClick={r => nav(`${base}/agent_manage_property/${r.propertyId}/applications`)} columns={[
        { key: 'a', title: 'Applicant', render: r => <><div>{r.applicantName}</div><div className="sub">{r.applicantEmail}</div></> },
        { key: 'p', title: 'Property address', render: r => addr(r.propertyAddress) },
        { key: 'd', title: 'Date sent', render: r => fmtDate(r.dateFormSent) },
        { key: 's', title: 'Status', render: applicationStatus }, forms.col,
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

const REF_TABS = [['open', 'Open'], ['accepted', 'Decided']];
export function Referencing() {
  const { tab } = useParams(), crud = useCrud(), shown = tab === 'accepted' ? 'accepted' : 'open';
  return (
    <Page title="Referencing" sub="Keep track of applicants' references. The checks themselves are done outside this site." actions={<Button onClick={() => crud.add('referencing')}>Add reference</Button>}>
      {crud.ui}
      <Tabs items={REF_TABS.map(([k, l]) => ({ to: `${base}/standalone-referencing/applications/${k}`, label: l }))} />
      <ResourceTable key={shown} resource="referencing" version={crud.version} params={{ tab: shown, sort: shown === 'open' ? 'moveInDate' : '-moveInDate' }} columns={[...REF_COLS, actionsCol(crud, 'referencing')]} />
    </Page>
  );
}
const REF_COLS = [
  { key: 'p', title: 'Property', render: r => <><div>{addr(r.address)}</div><div className="sub">Move in {fmtDate(r.moveInDate)} · {r.tenancyType}</div></> },
  { key: 'a', title: 'Applicants', render: r => r.applicants.map(a => <div key={a.id}>{a.fullName} <span className="sub">{a.phone} · {a.email}</span></div>) },
  { key: 'o', title: 'Status', render: r => r.outcome ? <Badge tone={r.outcome === 'accepted' ? 'green' : 'red'}>{r.outcome[0].toUpperCase() + r.outcome.slice(1)}</Badge> : r.applicants.map(a => <div key={a.id}><Badge tone={a.outcome === 'Pass' ? 'green' : 'amber'}>{a.outcome}</Badge></div>) },
  { key: 's', title: 'Identity · Credit · Residential · Income', render: r => r.applicants.map(a => <div key={a.id} className="sub">{(a.sections || []).map(s => `${s.name}: ${s.recommendation}`).join(' · ') || '—'}</div>) },
];
