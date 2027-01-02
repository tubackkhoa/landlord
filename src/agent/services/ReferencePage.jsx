// One reference that is kept outside a tenancy. Server: references/standalone.js
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useCrud } from '../../components/crud';
import { Badge, Button, Card, Field, Form, Loading, Modal, NotFound, Page, Tabs } from '../../components/ui';
import { useAct } from '../../components/useAct';
import { addr, api, base, fmtDate, TENANCY_TYPES, useApi } from '../../lib/api';

const CHECKS = [
    ['id', 'ID'],
    ['credit', 'Credit'],
    ['residential', 'Residential'],
    ['income', 'Income'],
  ],
  RESULTS = ['Pending Submission', 'In Review', 'Attention Required', 'Pass', 'Fail'].map(x => [x, x]);
const HELP = {
  id: 'Photo ID, right to rent, date of birth and nationality.',
  credit: 'The credit report, and sanctions lists.',
  residential: 'The current or last landlord, and how the rent was paid.',
  income: 'Payslips, bank statements or the employer.',
};
const tone = x =>
  ({ Pass: 'green', Fail: 'red' })[x] || (x === 'Not Available' || x === 'Pending Submission' ? 'grey' : 'amber');
const list = `${base}/standalone-referencing/applications/open`;

export default function ReferencePage() {
  const { id } = useParams(),
    nav = useNavigate(),
    { data: r, error, reload } = useApi(`/referencing/${id}`),
    { act, busy, message } = useAct(reload),
    crud = useCrud(mode => (mode === 'del' ? nav(list) : reload()));
  const [who, setWho] = useState(0),
    [tab, setTab] = useState('id'),
    [edit, setEdit] = useState(false);
  if (error) return <NotFound />;
  if (!r) return <Loading />;
  const a = r.applicants[who] || r.applicants[0],
    path = `/referencing/${id}/applicants/${a.id}`,
    check = (a.sections || []).find(s => s.name === tab),
    g = a.guarantors?.[0];
  const decide = outcome => act(() => api(`/referencing/${id}`, { method: 'PUT', body: { outcome } }));
  const put =
    (at, method = 'PUT') =>
    async body => {
      await api(path + at, { method, body });
      setEdit(false);
      await reload();
    };
  return (
    <Page
      crumb={
        <>
          <Link to={list}>Referencing</Link> / {addr(r.address)}
        </>
      }
      title={r.applicants.map(x => x.fullName).join(', ')}
      sub={`${addr(r.address)} · Move in ${fmtDate(r.moveInDate)} · ${TENANCY_TYPES[r.tenancyType] || r.tenancyType}`}
      actions={
        <div className="actions">
          <Button variant="outline" onClick={() => crud.edit('referencing', r)}>
            Edit reference
          </Button>
          <Button variant="ghost" onClick={() => crud.del('referencing', r)}>
            Delete
          </Button>
        </div>
      }
    >
      {crud.ui}
      {message}
      <Card title="Decision">
        {r.outcome ? (
          <>
            <p>
              <Badge tone={r.outcome === 'accepted' ? 'green' : 'red'}>
                {r.outcome === 'accepted' ? 'Accepted' : 'Declined'}
              </Badge>
            </p>
            <Button variant="outline" disabled={busy} onClick={() => decide(null)}>
              Open it again
            </Button>
          </>
        ) : (
          <>
            <p>Record the checks of each applicant below, then decide. Applicants are not contacted from here.</p>
            <div className="actions">
              <Button disabled={busy} onClick={() => decide('accepted')}>
                Accept
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => decide('declined')}>
                Decline
              </Button>
            </div>
          </>
        )}
      </Card>
      {r.applicants.length > 1 && (
        <Tabs items={r.applicants.map((x, i) => ({ key: i, label: x.fullName }))} value={who} onChange={setWho} />
      )}
      <div className="grid side">
        <Card
          title="Applicant"
          extra={
            !r.outcome && (
              <button className="link" onClick={() => setEdit(true)}>
                Edit
              </button>
            )
          }
        >
          <Field label="Name">{a.fullName}</Field>
          <Field label="Email">{a.email}</Field>
          <Field label="Phone">{a.phone}</Field>
          <Field label="Status">
            <Badge tone={tone(a.outcome)}>{a.outcome}</Badge>
          </Field>
          <Field label="Guarantor">
            {g ? [g.fullName || g.name, g.email, g.phone].filter(Boolean).join(' · ') || 'Yes' : 'None'}
          </Field>
        </Card>
        <div>
          <Card title="Checks">
            <Tabs items={CHECKS.map(([key, label]) => ({ key, label }))} value={tab} onChange={setTab} />
            <p className="muted">{HELP[tab]}</p>
            <Field label="Result">
              <Badge tone={tone(check?.recommendation)}>{check?.recommendation || 'Not checked yet'}</Badge>
            </Field>
            {r.outcome ? (
              <Field label="Note">{check?.note}</Field>
            ) : (
              <Form
                key={a.id + tab}
                initial={{ result: check?.recommendation || '', note: check?.note || '' }}
                fields={[
                  { name: 'result', label: 'Result', type: 'select', required: true, options: RESULTS },
                  { name: 'note', label: 'What did you check? (optional)', type: 'textarea' },
                ]}
                onSubmit={put(`/checks/${tab}`)}
                submitLabel="Save the result"
              />
            )}
          </Card>
          <Card title="Activity feed">
            <Form
              key={a.id + (a.feed?.length || 0)}
              fields={[{ name: 'text', label: 'Add a note', type: 'textarea', required: true }]}
              onSubmit={put('/feed', 'POST')}
              submitLabel="Add note"
            />
            {[...(a.feed || [])].reverse().map((x, i) => (
              <div key={i} className="reminder">
                <span>
                  {x.text}
                  <div className="sub">
                    {x.by}, {new Date(x.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}
                  </div>
                </span>
              </div>
            ))}
          </Card>
        </div>
      </div>
      {edit && (
        <Modal title="Edit applicant" onClose={() => setEdit(false)}>
          <Form
            initial={{
              fullName: a.fullName,
              email: a.email || '',
              phone: a.phone || '',
              guarantorName: g?.fullName || g?.name || '',
              guarantorEmail: g?.email || '',
              guarantorPhone: g?.phone || '',
            }}
            fields={[
              { name: 'fullName', label: 'Full name', required: true },
              { name: 'email', label: 'Email', type: 'email' },
              { name: 'phone', label: 'Phone' },
              { name: 'guarantorName', label: 'Guarantor: name' },
              { name: 'guarantorEmail', label: 'Guarantor: email', type: 'email' },
              { name: 'guarantorPhone', label: 'Guarantor: phone' },
            ]}
            onSubmit={put('')}
          />
        </Modal>
      )}
    </Page>
  );
}
