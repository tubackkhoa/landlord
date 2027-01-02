import { useNavigate, useParams } from 'react-router-dom';
import { useState } from 'react';
import { actionsCol, useCrud } from '../../components/crud';
import { Badge, Button, Page, ResourceTable, Tabs } from '../../components/ui';
import { addr, base, fmtDate, STAGES, TENANCY_TYPES, useApi } from '../../lib/api';
import { AccessRequests } from '../AccessRequests';
import { RentReviews } from './RentReview';

const TABS = [
  ['all', 'All tenancies'],
  ['open', 'Open applications'],
  ['current', 'Current tenancies'],
  ['ending', 'Ending soon'],
  ['rent-reviews', 'Rent reviews'],
];

// tenancies added here name the person; captured ones only have an agent id that matches a user
export const addedBy = (t, agents) =>
  t.detail?.main?.addedBy?.name || agents?.find(a => +a.agent_id === +t.detail?.main?.agentId)?.fullname || '-';

export const cols = agents => [
  {
    key: 'p',
    title: 'Property',
    render: r => (
      <>
        <div>{addr(r.property.address)}</div>
        <div className="sub">
          {(r.detail?.tenants || [])
            .map(x => x.contactDetails?.fullname)
            .filter(Boolean)
            .join(', ')}
        </div>
      </>
    ),
  },
  { key: 's', title: 'Contract start date', render: r => fmtDate(r.tenancy.startDate) },
  { key: 'e', title: 'Contract end date', render: r => fmtDate(r.tenancy.endDate) },
  { key: 'te', title: 'Tenancy end date', render: r => fmtDate(r.tenancy.tenancyEndDate) },
  { key: 't', title: 'Type', render: r => TENANCY_TYPES[r.tenancy.type] },
  { key: 'by', title: 'Added by', render: r => addedBy(r, agents) },
  {
    key: 'st',
    title: 'Status',
    render: r => <Badge tone={r.tenancy.stage === 6 ? 'green' : 'amber'}>{STAGES[r.tenancy.stage]}</Badge>,
  },
];

const filtersFor = agents => {
  const people = (agents || []).filter(a => a.email).map(a => [a.id, a.fullname]);
  return [
    { name: 'start', label: 'Contract start date', type: 'range' },
    { name: 'end', label: 'Contract end date', type: 'range' },
    { name: 'tenancyEnd', label: 'Tenancy end date', type: 'range' },
    { name: 'type', label: 'Type', options: Object.entries(TENANCY_TYPES) },
    { name: 'completed', label: 'Completed', type: 'yesno' },
    { name: 'renewal', label: 'Renewals', type: 'yesno', yes: 'Only renewals', no: 'No renewals' },
    { name: 'archived', label: 'Archived properties', type: 'yesno', yes: 'Only archived', no: 'Not archived' },
    { name: 'administrator', label: 'Managed by', options: people },
    { name: 'addedBy', label: 'Added by', options: people },
  ];
};

export function Tenancies() {
  const { tab } = useParams();
  const nav = useNavigate();
  const view = ['open', 'current', 'ending'].includes(tab) ? tab : '',
    [approved, setApproved] = useState(0);
  const open = (r, page = 'overview') => nav(`${base}/tenancy/${r.id}/${page}`);
  const crud = useCrud((mode, t) => mode === 'add' && open(t));
  const agents = useApi('/agents', { limit: 1000 }).data?.results;
  const columns = [...cols(agents), actionsCol(crud, 'tenancies')];
  return (
    <Page
      title="Tenancies"
      sub={view === 'ending' ? 'Tenancies that end within 60 days. Add a move out from the property page.' : undefined}
      actions={<Button onClick={() => crud.add('tenancies')}>Add new tenancy</Button>}
    >
      {crud.ui}
      <AccessRequests role="tenant" onApproved={() => setApproved(n => n + 1)} />
      <Tabs items={TABS.map(([k, label]) => ({ to: `${base}/tenancies/${k}`, label }))} />
      {tab === 'rent-reviews' ? (
        <RentReviews onOpen={open} />
      ) : (
        <ResourceTable
          key={tab}
          resource="tenancies"
          version={crud.version + approved}
          filters={filtersFor(agents)}
          params={{ view, sort: '-tenancy.startDate' }}
          columns={columns}
          onRowClick={r => open(r)}
        />
      )}
    </Page>
  );
}
