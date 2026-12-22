import { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { Page, Card, ResourceTable, Badge, Field, DataTable, Button, NotFound } from '../components/ui';
import { useApi, base, addr } from '../lib/api';
import { useCrud, actionsCol } from '../components/crud';
import { AccessRequests } from './AccessRequests';

const amlBadge = l => {
  const s = l.aml?.amlCheck?.status;
  if (!l.aml?.supportsAml) return <Badge>Not available</Badge>;
  return s ? <Badge tone={s === 'satisfactory' ? 'green' : 'amber'}>{s}</Badge> : <Badge>Not requested</Badge>;
};

export function Landlords() {
  const nav = useNavigate();
  const crud = useCrud();
  const [approved, setApproved] = useState(0);
  return (
    <Page title="Landlords" actions={<Button onClick={() => nav(`${base}/landlord/add`)}>New landlord</Button>}>
      {crud.ui}
      <AccessRequests role="landlord" onApproved={() => setApproved(n => n + 1)} />
      <ResourceTable version={crud.version + approved} resource="landlords" onRowClick={r => nav(`${base}/landlords/${r.id}`)} columns={[
        { key: 'name', title: 'Landlords', render: r => <><div>{r.name}</div><div className="sub">{r.email}</div></> },
        { key: 'aml', title: 'AML status', render: amlBadge },
        { key: 'date', title: 'Date AML completed', render: r => r.aml?.amlCheck?.completedAt || 'n/a' },
        { key: 'props', title: 'Properties', render: r => r.propertyIds?.length || '-' },
        actionsCol(crud, 'landlords'),
      ]} />
    </Page>
  );
}

export function LandlordDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: l, error, reload } = useApi(`/landlords/${id}/full`);
  const crud = useCrud(mode => (mode === 'del' ? nav(`${base}/landlords`) : reload()));
  if (error) return <NotFound />;
  if (!l) return <Page><p>Loading…</p></Page>;
  const c = l.detail?.contactDetails || {};
  const bank = l.detail?.bankAccount || {};
  return (
    <Page crumb={<><Link to={`${base}/landlords`}>Landlords</Link> / {l.name}</>} title={l.name} sub={l.email}
      actions={<div style={{ display: 'flex', gap: 10 }}>
        <Button variant="outline" onClick={() => crud.edit('landlords', l)}>Edit landlord</Button>
        <Button variant="ghost" onClick={() => crud.del('landlords', l)}>Delete</Button>
      </div>}>
      <div className="grid c2">
        <Card title="Contact details">
          <Field label="Name">{[c.title, l.name].filter(Boolean).join(' ')}</Field>
          <Field label="Email">{l.email}</Field>
          <Field label="Phone">{l.phone || c.phone}</Field>
          <Field label="Address">{addr(l.address)}</Field>
          <Field label="Company">{l.companyName}</Field>
          <Field label="AML status">{amlBadge(l)}</Field>
        </Card>
        <Card title="Bank details">
          <Field label="Account name">{bank.accountName}</Field>
          <Field label="Account number">{bank.accountNumber}</Field>
          <Field label="Sort code">{bank.accountSortCode}</Field>
        </Card>
      </div>
      <Card title={`Properties (${l.properties.length})`}>
        <DataTable rows={l.properties} empty="No linked properties" onRowClick={p => nav(`${base}/agent_manage_property/${p.id}/overview`)} columns={[
          { key: 'a', title: 'Address', render: p => addr(p.address || p.detail) },
          { key: 't', title: 'Tenancies', render: p => p.tenancyIds?.length || 0 },
        ]} />
      </Card>
      {crud.ui}
    </Page>
  );
}
