import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useSession } from '../../auth/session';
import { TestServicesSetting } from '../../components/TestServices';
import { Button, Card, DataTable, Field, Form, Loading, Modal, Page, Tabs } from '../../components/ui';
import { api, base, useApi } from '../../lib/api';
import { GmailCard, StripeCard } from './Integrations';
import { LetterTemplates } from './LetterTemplates';
import { StandardDocuments } from './StandardDocuments';

export function ManageBranch() {
  const { tab } = useParams();
  const { data: c, error, reload } = useApi('/kv/company');
  const { data: agents } = useApi('/agents', { sort: 'fullname', limit: 1000 });
  const { session } = useSession();
  const [edit, setEdit] = useState(false);
  const tabs = [
    ['company-details', 'Company details'],
    ['agents', 'Agents'],
    ['tenant-documents', 'Tenant documents'],
    ['letter-templates', 'Letter templates'],
    ['integrations', 'Integrations'],
    ['export-data', 'Export data'],
  ].map(([k, l]) => ({ to: `${base}/agent-manage-company/${k}`, label: l }));
  if (!c) return <Loading error={error} reload={reload} />;
  const a = c.address || {},
    bank = c.bankAccount || {},
    isAdmin = session.user.isAdmin;
  return (
    <Page
      crumb={
        <>
          <Link to={`${base}/agent_home`}>Home</Link>/Manage branch
        </>
      }
      title="Manage branch"
    >
      <Tabs items={tabs} />
      {tab === 'company-details' && (
        <>
          <Card
            title="Company details"
            extra={
              isAdmin && (
                <Button variant="outline" onClick={() => setEdit(true)}>
                  Edit company details
                </Button>
              )
            }
          >
            <Field label="Company name">{c.name}</Field>
            <Field label="Registered company name">{c.registeredName}</Field>
            <Field label="Phone number">{c.phone}</Field>
            <Field label="Email">{c.email}</Field>
            <Field label="Tenancy contact email">{c.tenancyContactEmail || 'No email entered'}</Field>
            <Field label="Address">{[a.line1, a.line2, a.line3, a.postcode].filter(Boolean).join(', ')}</Field>
            <Field label="Registration number (Scotland)">
              {c.scottishRegistrationNumber || 'Agency does not operate in Scotland'}
            </Field>
            <Field label="Registration number (Wales)">
              {c.welshRegistrationNumber || 'Agency does not operate in Wales'}
            </Field>
          </Card>
          <Card title="Client account details">
            <Field label="Bank account name">{c.bankAccount?.accountName}</Field>
            <Field label="Bank account number">{c.bankAccount?.accountNumber}</Field>
            <Field label="Bank account sort code">{c.bankAccount?.accountSortCode}</Field>
          </Card>
        </>
      )}
      {tab === 'agents' && (
        <Card
          title="Agents"
          extra={
            session.user.isAdmin && (
              <a className="btn primary" href="/admin">
                Manage accounts
              </a>
            )
          }
        >
          <DataTable
            rows={agents?.results}
            columns={[
              {
                key: 'n',
                title: 'Name',
                render: r => (
                  <>
                    <div>{r.fullname}</div>
                    <div className="sub">{r.email}</div>
                  </>
                ),
              },
              { key: 't', title: 'User type', render: r => (r.can_edit_company ? 'Agency admin' : 'Agent') },
              { key: 'j', title: 'Job role', render: r => r.job_role || '—' },
            ]}
          />
          {!session.user.isAdmin && <p className="muted">An agency admin can add people and change accounts.</p>}
        </Card>
      )}
      {tab === 'tenant-documents' && <StandardDocuments isAdmin={isAdmin} />}
      {tab === 'letter-templates' && <LetterTemplates isAdmin={isAdmin} />}
      {tab === 'integrations' && (
        <>
          <GmailCard />
          <StripeCard isAdmin={isAdmin} />
          <TestServicesSetting isAdmin={isAdmin} />
        </>
      )}
      {tab === 'export-data' && (
        <Card title="Export data">
          <h3>Tenancies</h3>
          <p>
            Export tenancy and property data from the branch you are currently logged into: <b>{c.name}</b>.
          </p>
          <a href="/api/export/tenancies.csv">
            <Button>Export</Button>
          </a>
        </Card>
      )}
      {edit && (
        <Modal title="Edit company details" onClose={() => setEdit(false)}>
          <Form
            initial={{
              name: c.name,
              registeredName: c.registeredName,
              phone: c.phone,
              email: c.email,
              tenancyContactEmail: c.tenancyContactEmail,
              line1: a.line1,
              line2: a.line2,
              line3: a.line3,
              postcode: a.postcode,
              scottishRegistrationNumber: c.scottishRegistrationNumber,
              welshRegistrationNumber: c.welshRegistrationNumber,
              accountName: bank.accountName,
              accountNumber: bank.accountNumber,
              accountSortCode: bank.accountSortCode,
            }}
            fields={[
              ['name', 'Company name', 'text', true],
              ['registeredName', 'Registered company name'],
              ['phone', 'Phone number'],
              ['email', 'Email', 'email'],
              ['tenancyContactEmail', 'Tenancy contact email', 'email'],
              ['line1', 'Address line 1'],
              ['line2', 'Address line 2'],
              ['line3', 'Town or city'],
              ['postcode', 'Postcode'],
              ['scottishRegistrationNumber', 'Registration number (Scotland)'],
              ['welshRegistrationNumber', 'Registration number (Wales)'],
              ['accountName', 'Client bank account name'],
              ['accountNumber', 'Client bank account number'],
              ['accountSortCode', 'Client bank account sort code'],
            ].map(([name, label, type, required]) => ({ name, label, type, required }))}
            onSubmit={async ({ line1, line2, line3, postcode, accountName, accountNumber, accountSortCode, ...v }) => {
              await api('/kv/company', {
                method: 'PUT',
                body: {
                  ...v,
                  address: { line1, line2, line3, postcode },
                  bankAccount: { accountName, accountNumber, accountSortCode },
                },
              });
              setEdit(false);
              reload();
            }}
          />
        </Modal>
      )}
    </Page>
  );
}
