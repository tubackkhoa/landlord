import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Page, ResourceTable, Badge, Tabs, Button } from '../components/ui';
import { useAct } from '../components/useAct';
import { api, base, addr, fmtDate } from '../lib/api';
import { applicationStatus, useApplicationForms } from '../components/Applications';
import { useCrud, actionsCol } from '../components/crud';

const APPLICATION_FILTERS = [{ name: 'status', label: 'Show', options: [['active', 'Active'], ['archived', 'Archived']] }, { name: 'completed', label: 'Form filled in', type: 'yesno' }];
export function Applications() {
  const nav = useNavigate();
  const crud = useCrud((mode, r) => mode === 'add' && r.token && forms.send(r));
  const forms = useApplicationForms(crud), [moved, setMoved] = useState(0), { act, busy, message } = useAct(() => setMoved(n => n + 1));
  const archive = r => act(() => api(`/applications/${r.id}`, { method: 'PUT', body: { status: r.status === 'archived' ? 'active' : 'archived' } }));
  return (
    <Page title="Applications" actions={<Button onClick={() => crud.add('applications')}>Add application</Button>}>
      {crud.ui}{forms.ui}{message}
      <ResourceTable resource="applications" filters={APPLICATION_FILTERS} version={crud.version + moved} onRowClick={r => nav(`${base}/agent_manage_property/${r.propertyId}/applications`)} columns={[
        { key: 'a', title: 'Applicant', render: r => <><div>{r.applicantName}</div><div className="sub">{r.applicantEmail}</div></> },
        { key: 'p', title: 'Property address', render: r => addr(r.propertyAddress) },
        { key: 'd', title: 'Date sent', render: r => fmtDate(r.dateFormSent) },
        { key: 's', title: 'Status', render: applicationStatus }, forms.col, { key: 'ar', title: '', render: r => <button className="btn ghost sm" disabled={busy} onClick={e => { e.stopPropagation(); archive(r); }}>{r.status === 'archived' ? 'Restore' : 'Archive'}</button> },
        actionsCol(crud, 'applications'),
      ]} />
    </Page>
  );
}

const MOVE_FILTERS = [{ name: 'type', label: 'Move type', options: [['move-in', 'Move in'], ['move-out', 'Move out']] }, { name: 'date', label: 'Date of move', type: 'range' }];
export function Utilities() {
  const nav = useNavigate();
  const crud = useCrud();
  return (
    <Page title="Utility management dashboard" actions={<Button onClick={() => crud.add('moves')}>Add a move</Button>}>
      {crud.ui}
      <h2 style={{ marginBottom: 14 }}>All moves</h2>
      <ResourceTable resource="moves" filters={MOVE_FILTERS} version={crud.version} params={{ sort: '-moveDate' }} onRowClick={r => nav(`${base}/agent_manage_property/${r.propertyId}/utilities`)} columns={[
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
const REF_FILTERS = [{ name: 'status', label: 'Applicant status', options: ['Pending Submission', 'In Review', 'Attention Required', 'Pass', 'Fail', 'Not Available'].map(x => [x, x]) }, { name: 'moveIn', label: 'Move in date', type: 'range' }];
export function Referencing() {
  const nav = useNavigate(), { tab } = useParams(), crud = useCrud(), shown = tab === 'accepted' ? 'accepted' : 'open', [order, setSort] = useState(null), sort = order || (shown === 'open' ? 'moveInDate' : '-moveInDate');
  return (
    <Page title="Referencing" sub="Keep track of applicants' references. The checks themselves are done outside this site." actions={<Button onClick={() => crud.add('referencing')}>Add reference</Button>}>
      {crud.ui}
      <Tabs items={REF_TABS.map(([k, l]) => ({ to: `${base}/standalone-referencing/applications/${k}`, label: l }))} />
      <ResourceTable key={shown} resource="referencing" filters={REF_FILTERS} version={crud.version} params={{ tab: shown, sort }}
        toolbar={<select className="input" aria-label="Order" style={{ width: 'auto' }} value={sort} onChange={e => setSort(e.target.value)}><option value="moveInDate">Earliest move in first</option><option value="-moveInDate">Latest move in first</option></select>} onRowClick={r => nav(`${base}/standalone-referencing/application/${r.id}`)} columns={[...REF_COLS, actionsCol(crud, 'referencing')]} />
    </Page>
  );
}
const REF_COLS = [
  { key: 'p', title: 'Property', render: r => <><div>{addr(r.address)}</div><div className="sub">Move in {fmtDate(r.moveInDate)} · {r.tenancyType}</div></> },
  { key: 'a', title: 'Applicants', render: r => r.applicants.map(a => <div key={a.id}>{a.fullName} <span className="sub">{a.phone} · {a.email}</span></div>) },
  { key: 'o', title: 'Status', render: r => r.outcome ? <Badge tone={r.outcome === 'accepted' ? 'green' : 'red'}>{r.outcome[0].toUpperCase() + r.outcome.slice(1)}</Badge> : r.applicants.map(a => <div key={a.id}><Badge tone={a.outcome === 'Pass' ? 'green' : 'amber'}>{a.outcome}</Badge></div>) },
  { key: 's', title: 'Identity · Credit · Residential · Income', render: r => r.applicants.map(a => <div key={a.id} className="sub">{(a.sections || []).map(s => `${s.name}: ${s.recommendation}`).join(' · ') || '—'}</div>) },
];
