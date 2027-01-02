import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { actionsCol, useCrud } from '../../components/crud';
import { Badge, Button, Page, ResourceTable, Tabs } from '../../components/ui';
import { addr, base, fmtDate } from '../../lib/api';

const REF_TABS = [
  ['open', 'Open'],
  ['accepted', 'Decided'],
];
const REF_FILTERS = [
  {
    name: 'status',
    label: 'Applicant status',
    options: ['Pending Submission', 'In Review', 'Attention Required', 'Pass', 'Fail', 'Not Available'].map(x => [
      x,
      x,
    ]),
  },
  { name: 'moveIn', label: 'Move in date', type: 'range' },
];

export function Referencing() {
  const nav = useNavigate(),
    { tab } = useParams(),
    crud = useCrud(),
    shown = tab === 'accepted' ? 'accepted' : 'open',
    [order, setSort] = useState(null),
    sort = order || (shown === 'open' ? 'moveInDate' : '-moveInDate');
  return (
    <Page
      title="Referencing"
      sub="Keep track of applicants' references. The checks themselves are done outside this site."
      actions={<Button onClick={() => crud.add('referencing')}>Add reference</Button>}
    >
      {crud.ui}
      <Tabs items={REF_TABS.map(([k, l]) => ({ to: `${base}/standalone-referencing/applications/${k}`, label: l }))} />
      <ResourceTable
        key={shown}
        resource="referencing"
        filters={REF_FILTERS}
        version={crud.version}
        params={{ tab: shown, sort }}
        toolbar={
          <select
            className="input"
            aria-label="Order"
            style={{ width: 'auto' }}
            value={sort}
            onChange={e => setSort(e.target.value)}
          >
            <option value="moveInDate">Earliest move in first</option>
            <option value="-moveInDate">Latest move in first</option>
          </select>
        }
        onRowClick={r => nav(`${base}/standalone-referencing/application/${r.id}`)}
        columns={[...REF_COLS, actionsCol(crud, 'referencing')]}
      />
    </Page>
  );
}
const REF_COLS = [
  {
    key: 'p',
    title: 'Property',
    render: r => (
      <>
        <div>{addr(r.address)}</div>
        <div className="sub">
          Move in {fmtDate(r.moveInDate)} · {r.tenancyType}
        </div>
      </>
    ),
  },
  {
    key: 'a',
    title: 'Applicants',
    render: r =>
      r.applicants.map(a => (
        <div key={a.id}>
          {a.fullName}{' '}
          <span className="sub">
            {a.phone} · {a.email}
          </span>
        </div>
      )),
  },
  {
    key: 'o',
    title: 'Status',
    render: r =>
      r.outcome ? (
        <Badge tone={r.outcome === 'accepted' ? 'green' : 'red'}>
          {r.outcome[0].toUpperCase() + r.outcome.slice(1)}
        </Badge>
      ) : (
        r.applicants.map(a => (
          <div key={a.id}>
            <Badge tone={a.outcome === 'Pass' ? 'green' : 'amber'}>{a.outcome}</Badge>
          </div>
        ))
      ),
  },
  {
    key: 's',
    title: 'Identity · Credit · Residential · Income',
    render: r =>
      r.applicants.map(a => (
        <div key={a.id} className="sub">
          {(a.sections || []).map(s => `${s.name}: ${s.recommendation}`).join(' · ') || '—'}
        </div>
      )),
  },
];
