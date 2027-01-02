// One tenant of a tenancy: payments, references, documents and emails. Server: tenancies/people.js, references/, email/.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { joinName } from '../../../shared/tenancy';
import { Badge, Button, Card, DataTable, Field, Loading, Modal, NotFound, Page, Tabs } from '../../components/ui';
import { useAct } from '../../components/useAct';
import { addr, api, base, fmtDate, money, titleCase, useApi } from '../../lib/api';
import { Referencing, when } from './Referencing';
import { TenantForm } from './TenantForm';

const TABS = [
  ['payments', 'Payments'],
  ['referencing', 'Referencing'],
  ['documents', 'Documents'],
  ['emails', 'Emails'],
];

export function TenantPage() {
  const { id, tid, tab = 'payments' } = useParams(),
    nav = useNavigate(),
    { data: t, error, reload } = useApi(`/tenancies/${id}/full`),
    { act, busy, message } = useAct(reload),
    [edit, setEdit] = useState(false);
  if (error) return <NotFound />;
  if (!t) return <Loading />;
  const x = t.detail?.tenants?.find(y => String(y.id) === tid);
  if (!x) return <NotFound />;
  const c = x.contactDetails || {},
    back = `${base}/tenancy/${id}/overview`,
    props = { t, x, act, busy, reload, path: `/tenancies/${id}/tenants/${tid}` };
  const remove = async () => {
    if (!confirm(`Delete ${c.fullname} from this tenancy? Their application and references are deleted too.`)) return;
    if (await act(() => api(props.path, { method: 'DELETE' }))) nav(back);
  };
  return (
    <Page
      crumb={
        <>
          <Link to={back}>{addr(t.property.address)}</Link> / {c.fullname}
        </>
      }
      title={c.fullname}
      actions={
        <div className="actions">
          <Button variant="outline" onClick={() => setEdit(true)}>
            Edit tenant
          </Button>
          {t.tenancy.stage !== 6 && (
            <Button variant="ghost" onClick={remove}>
              Delete tenant
            </Button>
          )}
        </div>
      }
    >
      {message}
      <Tabs items={TABS.map(([k, label]) => ({ to: `${base}/tenancy/${id}/tenant/${tid}/${k}`, label }))} />
      <div className="grid side">
        <Card title="Tenant">
          <Field label="Name">{joinName(c.title, c.fullname)}</Field>
          <Field label="Email">{x.email}</Field>
          <Field label="Phone">{c.phone}</Field>
          <Field label="Current address">{addr(c.address)}</Field>
          {x.payer && (
            <Field label="Pays the deposit">
              {[x.payer.name, x.payer.email, x.payer.phone, x.payer.address].filter(Boolean).join(' · ')}
            </Field>
          )}
          {x.forwarding && (
            <Field label="Forwarding address">
              {[
                addr(x.forwarding),
                x.forwarding.email,
                x.forwarding.phone,
                x.forwarding.nextOfKin && `next of kin ${x.forwarding.nextOfKin}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Field>
          )}
          <Field label="Guarantor">
            {x.guarantor?.name
              ? [x.guarantor.name, x.guarantor.email, x.guarantor.phone].filter(Boolean).join(' · ')
              : x.needsGuarantor
                ? 'Needed, not on the tenancy yet'
                : 'None'}
          </Field>
        </Card>
        <div>
          {tab === 'payments' ? (
            <Payments {...props} />
          ) : tab === 'referencing' ? (
            <Referencing {...props} />
          ) : tab === 'documents' ? (
            <Documents {...props} />
          ) : tab === 'emails' ? (
            <Emails {...props} />
          ) : null}
        </div>
      </div>
      {edit && (
        <Modal wide title="Update tenant" onClose={() => setEdit(false)}>
          <TenantForm
            t={t}
            x={x}
            onDone={() => {
              setEdit(false);
              reload();
            }}
          />
        </Modal>
      )}
    </Page>
  );
}

function Payments({ t, x }) {
  const p = t.moveInPayment,
    { data } = useApi('/rent_payments', { tenancyId: t.id, limit: 100, sort: '-date' });
  return (
    <>
      <Card title="Move-in payment">
        {t.detail?.main?.addedBy ? (
          <>
            <Field label="First rent">{money(p.rent, false)}</Field>
            <Field label="Deposit">{money(p.deposit, false)}</Field>
            {p.holding > 0 && <Field label="Less the holding deposit">{money(p.holding, false)}</Field>}
            <Field label="Total for all tenants">{money(p.total, false)}</Field>
            <Field label="Status">
              {p.receivedAt ? (
                <Badge tone="green">Received {fmtDate(p.receivedAt)}</Badge>
              ) : [6, 7].includes(t.tenancy.stage) ? (
                <Badge tone="amber">Waiting for payment</Badge>
              ) : (
                'Can be asked for once everyone has signed'
              )}
            </Field>
          </>
        ) : (
          <p className="muted">Collected in the old system.</p>
        )}
      </Card>
      <Card title="Rent">
        <Field label="Share of the rent">{money(t.rentShares[x.id], false)} a month</Field>
        <DataTable
          rows={data?.results}
          empty="No rent recorded for this tenancy yet"
          columns={[
            { key: 'd', title: 'Received', render: r => fmtDate(r.date) },
            { key: 'm', title: 'For', render: r => r.month },
            { key: 'a', title: 'Amount', render: r => money(r.amount, false) },
            { key: 'n', title: 'Note', render: r => r.note || '-' },
          ]}
        />
      </Card>
    </>
  );
}

function Documents({ t, x }) {
  const kinds = { id: 'Photo ID', income: 'Proof of income', address: 'Proof of address', other: 'Other' },
    own = (t.portal?.[x.id]?.references?.files || []).map(y => ({
      id: 'r' + y.fileId,
      name: y.fileName,
      url: `/api/files/${y.fileId}`,
      kind: kinds[y.type],
    })),
    shared = (t.detail?.files || []).map(y => ({
      id: y.fileId,
      name: y.fileName,
      url: y.fileUrl,
      kind: titleCase(y.type),
    }));
  const cols = [
    {
      key: 'n',
      title: 'Document',
      render: y => (
        <a href={y.url} target="_blank" rel="noreferrer">
          {y.name}
        </a>
      ),
    },
    { key: 'k', title: 'Kind', render: y => y.kind },
  ];
  return (
    <>
      <Card title="Sent by this tenant">
        <DataTable rows={own} columns={cols} empty="Nothing yet" />
      </Card>
      <Card title="Shared with all tenants">
        <DataTable rows={shared} columns={cols} empty="Nothing yet" />
      </Card>
    </>
  );
}

function Emails({ t, x, act, busy }) {
  const rows = (t.detail?.emails || [])
      .filter(e => e.tenantId === x.id)
      .map((e, i) => ({ ...e, key: e.id, id: i }))
      .reverse(),
    [open, setOpen] = useState(null);
  const again = (e, to) =>
    (to === 'me' || confirm(`Send “${e.subject}” to ${x.email} again?`)) &&
    act(
      () => api(`/tenancies/${t.id}/emails/${e.key}/again`, { method: 'POST', body: { to } }),
      r => `Sent to ${r.to}`,
    );
  return (
    <Card title={`Emails sent to ${x.contactDetails?.fullname}`}>
      <DataTable
        rows={rows}
        empty="No emails yet"
        columns={[
          {
            key: 's',
            title: 'Subject',
            render: e => (
              <>
                {e.text ? (
                  <button className="link" onClick={() => setOpen(e)}>
                    {e.subject}
                  </button>
                ) : (
                  e.about
                )}
                {e.documents?.length > 0 && <div className="sub">With {e.documents.join(', ')}</div>}
                {e.status === 'failed' && <div className="error">Not sent: {e.error}</div>}
              </>
            ),
          },
          {
            key: 'a',
            title: 'Sent',
            render: e => (
              <>
                {when(e.at)}
                <div className="sub">{e.to}</div>
              </>
            ),
          },
          {
            key: 'x',
            title: '',
            render: e =>
              e.key && (
                <span className="actions">
                  <button className="btn ghost sm" disabled={busy} onClick={() => again(e, 'me')}>
                    Send to myself
                  </button>
                  <button className="btn ghost sm" disabled={busy} onClick={() => again(e)}>
                    Send again
                  </button>
                </span>
              ),
          },
        ]}
      />
      {open && (
        <Modal wide title={open.subject} onClose={() => setOpen(null)}>
          <p className="sub">
            To {open.to}, {when(open.at)}, by {open.by}
          </p>
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{open.text}</p>
        </Modal>
      )}
    </Card>
  );
}
