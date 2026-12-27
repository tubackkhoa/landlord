import { useState } from 'react';
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom';
import { Page, Card, Field, Tabs, Button, DataTable, Modal, Form, Badge } from '../components/ui';

const INTEGRATION_NAMES = { myDepositsCustodial: 'mydeposits Custodial', myDepositsInsurance: 'mydeposits Insured', tdsCustodial: 'TDS Custodial', tdsInsurance: 'TDS Insured', dpsCustodial: 'DPS Custodial' };
import { useApi, api, base, addr } from '../lib/api';
import { useSession } from '../auth/session';

const Promo = ({ title, lead, bullets, cta }) => (
  <Page>
    <Card className="promo">
      <h1>{title}</h1>
      <p style={{ fontSize: 18 }}>{lead}</p>
      <ul style={{ maxWidth: 640, margin: '20px auto' }}>{bullets.map(b => <li key={b}>{b}</li>)}</ul>
      <Button onClick={() => alert('Thanks — we will be in touch.')}>{cta}</Button>
    </Card>
  </Page>
);

export const TermsOfBusiness = () => <Promo title="Terms of Business" cta="I'm interested"
  lead="Send and sign Landlord Terms of Business. Create a new agreement in seconds."
  bullets={['Select the service level, confirm the fees and add additional services', 'Add bespoke clauses negotiated with your landlords', 'Easily share with your landlords for signing', 'See the details for every Terms of Business agreement in one dashboard']} />;

export const RentAd = () => <Promo title="Rent Collection" cta="Get started with Rent Collection"
  lead="Imagine never having to chase tenants for rent again."
  bullets={['No more chasing, with automated reminders to tenants', '100% correct payment references, making reconciliation easy', 'Dashboards giving you visibility on the status of each payment']} />;

export function MySettings() {
  const { data: s } = useApi('/session');
  const { logout } = useSession();
  const nav = useNavigate();
  const [pw, setPw] = useState(false), [done, setDone] = useState(false);
  return (
    <Page title="My Account">
      <Card>
        <Field label="Name">{s?.user?.fullname}</Field>
        <Field label="Email">{s?.user?.email}</Field>
        <Field label="Role">{s?.userRoleGroup}</Field>
        <Field label="Enable notifications">Enable your browser notifications to get updates on your tenancies</Field>
        <Field label="Referencing Report Email Preferences">Tell us who else you would like us to notify when a reference report is ready</Field>
        <Field label="Marketing preferences">Set and update your marketing preferences</Field>
        <Field label="Password">{done ? 'Your password was changed.' : <Button variant="outline" onClick={() => setPw(true)}>Change password</Button>}</Field>
        <Field label="Logout"><Button variant="outline" onClick={async () => { await logout(); nav('/sign-in'); }}>Sign out of your account</Button></Field>
      </Card>
      {pw && <Modal title="Change password" onClose={() => setPw(false)}>
        <Form submitLabel="Change password" fields={[{ name: 'current', label: 'Current password', type: 'password', required: true }, { name: 'password', label: 'New password (at least 10 characters)', type: 'password', required: true }, { name: 'again', label: 'New password again', type: 'password', required: true }]}
          onSubmit={async v => { if (v.password !== v.again) throw new Error("The new passwords don't match"); await api('/auth/password', { method: 'POST', body: { current: v.current, password: v.password } }); setPw(false); setDone(true); }} />
      </Modal>}
    </Page>
  );
}

const GMAIL_RESULT = {
  cancelled: 'Connecting Gmail was cancelled.', expired: 'That attempt expired. Please try again.', failed: 'Something went wrong while connecting Gmail. Please try again.',
  no_permission: "Gmail wasn't connected: tick “Send email on your behalf” when Google asks.", unavailable: "Google sign-in isn't set up on the server.",
};
function GmailCard() {
  const { data: g, reload } = useApi('/gmail/status');
  const [sp] = useSearchParams();
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState(null);
  if (!g) return null;
  const run = async fn => { setBusy(true); setMsg(null); try { setMsg({ ok: await fn() }); } catch (e) { setMsg({ err: e.message }); } setBusy(false); reload(); };
  const result = !msg && !g.ready && GMAIL_RESULT[sp.get('gmail')];
  return (
    <Card title="Gmail" extra={<Badge tone={g.ready ? 'green' : g.needsReconnect ? 'red' : 'grey'}>{g.ready ? 'Connected' : g.needsReconnect ? 'Reconnect needed' : 'Not connected'}</Badge>}>
      <p>{g.ready ? <>Tenants are emailed from <b>{g.email}</b>.</> : g.needsReconnect ? <>Google no longer accepts the connection to <b>{g.email}</b>. Connect it again to email tenants.</> : 'Connect the Gmail account that tenants should be emailed from. The app can only send email, not read it.'}</p>
      {result && <p className="error" role="alert">{result}</p>}
      {msg?.err && <p className="error" role="alert">{msg.err}</p>}{msg?.ok && <p role="status">{msg.ok}</p>}
      {!g.available ? <p className="muted">{GMAIL_RESULT.unavailable}</p> : <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {g.ready && <Button disabled={busy} onClick={() => run(async () => `Test email sent to ${(await api('/gmail/test', { method: 'POST' })).to}.`)}>{busy ? 'Please wait…' : 'Send a test email'}</Button>}
        <a className={'btn ' + (g.ready ? 'outline' : 'primary')} href="/api/gmail/start">{g.ready ? 'Use another account' : 'Connect Gmail'}</a>
        {g.email && <Button variant="ghost" disabled={busy} onClick={() => run(async () => { await api('/gmail', { method: 'DELETE' }); return 'Gmail disconnected.'; })}>Disconnect</Button>}
      </div>}
    </Card>
  );
}

export function ManageBranch() {
  const { tab } = useParams();
  const { data: c, reload } = useApi('/kv/company');
  const { data: agents } = useApi('/agents', { sort: 'fullname', limit: 1000 });
  const { session } = useSession();
  const { data: integrations } = useApi('/kv/integration');
  const [edit, setEdit] = useState(false);
  const tabs = [['company-details', 'Company details'], ['agents', 'Agents'], ['integrations', 'Integrations'], ['export-data', 'Export data']].map(([k, l]) => ({ to: `${base}/agent-manage-company/${k}`, label: l }));
  if (!c) return <Page><p>Loading…</p></Page>;
  const a = c.address || {};
  return (
    <Page crumb={<><Link to={`${base}/agent_home`}>Home</Link>/Manage branch</>} title="Manage branch">
      <Tabs items={tabs} />
      {tab === 'company-details' && <>
        <Card title="Company details" extra={<Button variant="outline" onClick={() => setEdit(true)}>Edit company details</Button>}>
          <Field label="Company name">{c.name}</Field>
          <Field label="Registered company name">{c.registeredName}</Field>
          <Field label="Phone number">{c.phone}</Field>
          <Field label="Email">{c.email}</Field>
          <Field label="Tenancy contact email">{c.tenancyContactEmail || 'No email entered'}</Field>
          <Field label="Address">{[a.line1, a.line2, a.line3, a.postcode].filter(Boolean).join(', ')}</Field>
          <Field label="Registration number (Scotland)">{c.scottishRegistrationNumber || 'Agency does not operate in Scotland'}</Field>
          <Field label="Registration number (Wales)">{c.welshRegistrationNumber || 'Agency does not operate in Wales'}</Field>
        </Card>
        <Card title="Client account details">
          <Field label="Bank account name">{c.bankAccount?.accountName}</Field>
          <Field label="Bank account number">{c.bankAccount?.accountNumber}</Field>
          <Field label="Bank account sort code">{c.bankAccount?.accountSortCode}</Field>
        </Card>
      </>}
      {tab === 'agents' && <Card title="Agents" extra={session.user.isAdmin && <a className="btn primary" href="/admin">Manage accounts</a>}><DataTable rows={agents?.results} columns={[
        { key: 'n', title: 'Name', render: r => <><div>{r.fullname}</div><div className="sub">{r.email}</div></> },
        { key: 't', title: 'User type', render: r => r.can_edit_company ? 'Agency admin' : 'Agent' },
        { key: 'j', title: 'Job role', render: r => r.job_role || '—' }]} />
        {!session.user.isAdmin && <p className="muted">An agency admin can add people and change accounts.</p>}</Card>}
      {tab === 'integrations' && <GmailCard />}
      {tab === 'integrations' && (integrations || []).map(i => (
        <Card key={i.type} title={INTEGRATION_NAMES[i.type] || i.type} extra={<Badge tone={i.integrated ? 'green' : 'grey'}>{i.integrated ? 'Connected' : 'Not connected'}</Badge>}>
          <ol><li>Connect to {INTEGRATION_NAMES[i.type]?.split(' ')[0]}.</li><li>Log in and grant access when asked.</li><li>Select the branch you want to connect.</li></ol>
          <Button variant="outline">Connect to {INTEGRATION_NAMES[i.type] || i.type}</Button>
        </Card>))}
      {tab === 'export-data' && <Card title="Export data">
        <h3>Tenancies</h3><p>Export tenancy and property data from the branch you are currently logged into: <b>{c.name}</b>.</p>
        <a href="/api/export/tenancies.csv"><Button>Export</Button></a>
      </Card>}
      {edit && <Modal title="Edit company details" onClose={() => setEdit(false)}>
        <Form initial={{ name: c.name, phone: c.phone, email: c.email, tenancyContactEmail: c.tenancyContactEmail }}
          fields={[{ name: 'name', label: 'Company name' }, { name: 'phone', label: 'Phone number' }, { name: 'email', label: 'Email' }, { name: 'tenancyContactEmail', label: 'Tenancy contact email' }]}
          onSubmit={async v => { await api('/kv/company', { method: 'PUT', body: v }); setEdit(false); reload(); }} />
      </Modal>}
    </Page>
  );
}

// Global search: queries each resource through the same generic endpoint
export function Search() {
  const [sp] = useSearchParams();
  const q = sp.get('q') || '';
  const nav = useNavigate();
  const L = useApi('/landlords', { q, limit: 10 }), P = useApi('/properties', { q, limit: 10 }), T = useApi('/tenancies', { q, limit: 10 }), R = useApi('/referencing', { q, limit: 10 });
  return (
    <Page title={`Search: "${q}"`}>
      <Card title={`Landlords (${L.data?.total ?? 0})`}><DataTable rows={L.data?.results} onRowClick={r => nav(`${base}/landlords/${r.id}`)} columns={[{ key: 'n', title: 'Name', render: r => r.name }, { key: 'e', title: 'Email', render: r => r.email }]} /></Card>
      <Card title={`Properties (${P.data?.total ?? 0})`}><DataTable rows={P.data?.results} onRowClick={r => nav(`${base}/agent_manage_property/${r.id}/overview`)} columns={[{ key: 'a', title: 'Address', render: r => addr(r.address || r.detail) }]} /></Card>
      <Card title={`Referencing (${R.data?.total ?? 0})`}><DataTable rows={R.data?.results} columns={[{ key: 'a', title: 'Applicants', render: r => r.applicants.map(a => a.fullName).join(', ') }, { key: 'p', title: 'Property', render: r => addr(r.address) }]} /></Card>
      <Card title={`Tenancies (${T.data?.total ?? 0})`}><DataTable rows={T.data?.results} onRowClick={r => nav(`${base}/tenancy/${r.id}/overview`)} columns={[{ key: 'a', title: 'Property', render: r => addr(r.property.address) }]} /></Card>
    </Page>
  );
}
