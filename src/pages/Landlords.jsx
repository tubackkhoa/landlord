import { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { Page, Card, ResourceTable, Badge, Field, DataTable, Button, Modal, Form } from '../components/ui';
import { useApi, api, base, addr } from '../lib/api';

const amlBadge = l => {
  const s = l.aml?.amlCheck?.status;
  if (!l.aml?.supportsAml) return <Badge>Not available</Badge>;
  return s ? <Badge tone={s === 'satisfactory' ? 'green' : 'amber'}>{s}</Badge> : <Badge>Not requested</Badge>;
};

export function Landlords() {
  const nav = useNavigate();
  return (
    <Page title="Landlords">
      <ResourceTable resource="landlords" onRowClick={r => nav(`${base}/landlords/${r.id}`)} columns={[
        { key: 'name', title: 'Landlords', render: r => <><div>{r.name}</div><div className="sub">{r.email}</div></> },
        { key: 'aml', title: 'AML status', render: amlBadge },
        { key: 'date', title: 'Date AML completed', render: r => r.aml?.amlCheck?.completedAt || 'n/a' },
        { key: 'props', title: 'Properties', render: r => r.propertyIds?.length || '-' },
      ]} />
    </Page>
  );
}

export function LandlordDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: l, reload } = useApi(`/landlords/${id}/full`);
  const [edit, setEdit] = useState(false);
  if (!l) return <Page><p>Loading…</p></Page>;
  const c = l.detail?.contactDetails || {};
  const bank = l.detail?.bankAccount || {};
  return (
    <Page crumb={<><Link to={`${base}/landlords`}>Landlords</Link> / {l.name}</>} title={l.name} sub={l.email}
      actions={<div style={{ display: 'flex', gap: 10 }}>
        <Button variant="outline" onClick={() => setEdit(true)}>Edit landlord</Button>
        <Button variant="ghost" onClick={async () => { if (confirm('Delete this landlord?')) { await api(`/landlords/${id}`, { method: 'DELETE' }); nav(`${base}/landlords`); } }}>Delete</Button>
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
      {edit && (
        <Modal title="Edit landlord" onClose={() => setEdit(false)}>
          <Form initial={{ name: l.name, email: l.email, phone: l.phone, address1: l.address?.address1, city: l.address?.city, postcode: l.address?.postcode }}
            fields={[{ name: 'name', label: 'Name' }, { name: 'email', label: 'Email' }, { name: 'phone', label: 'Phone' }, { name: 'address1', label: 'Address' }, { name: 'city', label: 'City' }, { name: 'postcode', label: 'Postcode' }]}
            onSubmit={async v => { await api(`/landlords/${id}`, { method: 'PUT', body: { name: v.name, email: v.email, phone: v.phone, address: { ...l.address, address1: v.address1, city: v.city, postcode: v.postcode } } }); setEdit(false); reload(); }} />
        </Modal>
      )}
    </Page>
  );
}
