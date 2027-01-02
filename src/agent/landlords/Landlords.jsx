import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AML_STATUS } from '../../../shared/tenancy';
import { actionsCol, useCrud } from '../../components/crud';
import { Badge, Button, Card, DataTable, Field, Form, Modal, NotFound, Page, ResourceTable } from '../../components/ui';
import { addr, api, base, fmtDate, isoDay, useApi } from '../../lib/api';
import { AccessRequests } from '../AccessRequests';

const amlBadge = l => {
  const s = l.aml?.amlCheck?.status;
  if (!l.aml?.supportsAml) return <Badge>Not available</Badge>;
  return s ? (
    <Badge tone={s === 'satisfactory' ? 'green' : 'amber'}>{AML_STATUS[s] || s}</Badge>
  ) : (
    <Badge>Not requested</Badge>
  );
};

const AML_FILTER = [
  {
    name: 'aml',
    label: 'AML status',
    options: [['not-requested', 'Not requested'], ...Object.entries(AML_STATUS), ['not-available', 'Not available']],
  },
];

export function Landlords() {
  const nav = useNavigate();
  const crud = useCrud();
  const [approved, setApproved] = useState(0);
  return (
    <Page title="Landlords" actions={<Button onClick={() => nav(`${base}/landlord/add`)}>New landlord</Button>}>
      {crud.ui}
      <AccessRequests role="landlord" onApproved={() => setApproved(n => n + 1)} />
      <ResourceTable
        version={crud.version + approved}
        resource="landlords"
        filters={AML_FILTER}
        onRowClick={r => nav(`${base}/landlords/${r.id}`)}
        columns={[
          {
            key: 'name',
            title: 'Landlords',
            render: r => (
              <>
                <div>{r.name}</div>
                <div className="sub">{r.email}</div>
              </>
            ),
          },
          { key: 'aml', title: 'AML status', render: amlBadge },
          {
            key: 'date',
            title: 'Date AML completed',
            render: r => (r.aml?.amlCheck?.completedAt ? fmtDate(r.aml.amlCheck.completedAt) : '-'),
          },
          { key: 'props', title: 'Properties', render: r => r.propertyIds?.length || '-' },
          actionsCol(crud, 'landlords'),
        ]}
      />
    </Page>
  );
}

export function LandlordDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: l, error, reload } = useApi(`/landlords/${id}/full`);
  const crud = useCrud(mode => (mode === 'del' ? nav(`${base}/landlords`) : reload())),
    [aml, setAml] = useState(false);
  if (error) return <NotFound />;
  if (!l)
    return (
      <Page>
        <p>Loading…</p>
      </Page>
    );
  const c = l.detail?.contactDetails || {};
  const bank = l.detail?.bankAccount || {},
    d = l.detail || {},
    history = d.amlHistory || [];
  return (
    <Page
      crumb={
        <>
          <Link to={`${base}/landlords`}>Landlords</Link> / {l.name}
        </>
      }
      title={l.name}
      sub={l.email}
      actions={
        <div style={{ display: 'flex', gap: 10 }}>
          <Button variant="outline" onClick={() => crud.edit('landlords', l)}>
            Edit landlord
          </Button>
          <Button variant="ghost" onClick={() => crud.del('landlords', l)}>
            Delete
          </Button>
        </div>
      }
    >
      <div className="grid c2">
        <Card title="Contact details">
          <Field label="Name">{[c.title, l.name].filter(Boolean).join(' ')}</Field>
          <Field label="Email">{l.email}</Field>
          <Field label="Phone">{l.phone || c.phone}</Field>
          <Field label="Address">{addr(l.address)}</Field>
          <Field label="Company">{l.companyName}</Field>
          <Field label="Email greeting">{c.salutation}</Field>
          <Field label="Date of birth">{d.dateOfBirth && fmtDate(d.dateOfBirth)}</Field>
          <Field label="Address for notices">
            {d.section48Address?.address1 ? addr(d.section48Address) : 'Same as the address'}
          </Field>
          <Field label="Registration number">{d.registrationId}</Field>
          <Field label="Licence number">{d.rentSmartWalesLicenseNumber}</Field>
          <Field label="Signs agreements">
            {d.signForLandlord ? 'The agent signs for the landlord' : 'The landlord'}
          </Field>
        </Card>
        <div>
          <Card title="Bank details">
            <Field label="Account name">{bank.accountName}</Field>
            <Field label="Account number">{bank.accountNumber}</Field>
            <Field label="Sort code">{bank.accountSortCode}</Field>
            <Field label="Joint account">
              {bank.isJointAccount == null ? null : bank.isJointAccount ? 'Yes' : 'No'}
            </Field>
          </Card>
          <Card
            title="Money laundering check (AML)"
            extra={
              <Button variant="outline" onClick={() => setAml(true)}>
                Record a result
              </Button>
            }
          >
            <Field label="Status">{amlBadge(l)}</Field>
            <p className="muted">Do the check with your own provider, and record the result here.</p>
            {[...history].reverse().map((h, i) => (
              <div key={i} className="reminder">
                <span>
                  <b>{AML_STATUS[h.status]}</b> on {fmtDate(h.date)}
                  {h.note && <div>{h.note}</div>}
                  <div className="sub">
                    Recorded by {h.by} on {fmtDate(h.at)}
                  </div>
                </span>
              </div>
            ))}
          </Card>
        </div>
      </div>
      <Card title={`Properties (${l.properties.length})`}>
        <DataTable
          rows={l.properties}
          empty="No linked properties"
          onRowClick={p => nav(`${base}/agent_manage_property/${p.id}/overview`)}
          columns={[
            { key: 'a', title: 'Address', render: p => addr(p.address || p.detail) },
            { key: 't', title: 'Tenancies', render: p => p.tenancyIds?.length || 0 },
          ]}
        />
      </Card>
      {aml && (
        <Modal title="Record an AML result" onClose={() => setAml(false)}>
          <Form
            initial={{ date: isoDay() }}
            fields={[
              { name: 'status', label: 'Status', type: 'select', required: true, options: Object.entries(AML_STATUS) },
              { name: 'date', label: 'Date', type: 'date', required: true },
              { name: 'note', label: 'Note (optional)', type: 'textarea' },
            ]}
            onSubmit={async v => {
              await api(`/landlords/${l.id}/aml`, { method: 'POST', body: v });
              setAml(false);
              reload();
            }}
          />
        </Modal>
      )}
      {crud.ui}
    </Page>
  );
}
