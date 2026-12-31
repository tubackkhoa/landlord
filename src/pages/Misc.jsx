import { useState } from 'react';
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom';
import { Page, Card, Field, Tabs, Button, DataTable, Modal, Form, Badge, Loading } from '../components/ui';
import { useApi, api, base, addr, fmtDate } from '../lib/api';
import { useSession } from '../auth/session';
import { LetterTemplates } from './LetterTemplates';
import { TestServicesSetting } from '../components/TestServices';
import { StandardDocuments } from './StandardDocuments';
import { ChangePassword } from '../auth/ChangePassword';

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
        <Field label="Password">{done ? 'Your password was changed.' : <Button variant="outline" onClick={() => setPw(true)}>Change password</Button>}</Field>
        <Field label="Logout"><Button variant="outline" onClick={async () => { await logout(); nav('/sign-in'); }}>Sign out of your account</Button></Field>
      </Card>
      {pw && <ChangePassword onClose={() => setPw(false)} onDone={() => { setPw(false); setDone(true); }} />}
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

// Keys are saved on the server and never shown again: only their last four characters
function StripeCard({ isAdmin }) {
  const { data, reload } = useApi('/connections'), [key, setKey] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState(null), c = data?.find(x => x.provider === 'stripe'); if (!c) return null;
  const run = async (path, method, body, ok) => { setBusy(true); setMsg(null); try { await api('/connections/stripe/' + path, { method, body }); setKey(''); setMsg({ ok }); } catch (e) { setMsg({ err: e.message }); } setBusy(false); reload(); };
  const MODE = { off: ['Off', 'grey'], test: ['Test mode', 'amber'], live: ['Live', 'green'] }, [label, tone] = MODE[c.mode];
  const LIVE = 'Switch online payments to live? Tenants can then pay real money online. First check in Stripe which bank account it is paid out to.';
  return (
    <Card title="Stripe: online payments" extra={<Badge tone={tone}>{label}</Badge>}>
      <p>Tenants can pay their first rent and deposit online, on Stripe's own page. Start with a test key: only agents can then try a pretend payment. Switch to live when Stripe has approved your business.</p>
      {['test', 'live'].map(m => { const k = c.keys[m]; return <div key={m} className="reminder"><span><b>{m === 'test' ? 'Test key' : 'Live key'}</b><div className={k?.broken ? 'error' : 'muted'}>{!k ? 'Not added' : k.broken ? 'This key can no longer be read. Add it again.' : `Ends in ${k.ending}, added by ${k.addedBy} on ${fmtDate(k.addedAt)}`}</div></span>
        {isAdmin && k && <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{c.mode === m ? <Button variant="outline" disabled={busy} onClick={() => run('mode', 'PUT', { mode: 'off' }, 'Online payments are off.')}>Switch off</Button> : !k.broken && <Button disabled={busy} onClick={() => (m === 'test' || confirm(LIVE)) && run('mode', 'PUT', { mode: m }, m === 'test' ? 'Test mode is on.' : 'Tenants can now pay online.')}>Use {m}</Button>}<Button variant="ghost" disabled={busy} onClick={() => confirm(`Remove the ${m} key?`) && run(`key/${m}`, 'DELETE', undefined, 'Key removed.')}>Remove</Button></span>}</div>; })}
      {msg?.err && <p className="error" role="alert">{msg.err}</p>}{msg?.ok && <p role="status">{msg.ok}</p>}
      {!c.available ? <p className="muted">The server isn't set up to store keys.</p> : !isAdmin ? <p className="muted">Only an agency admin can change this.</p> : <form className="form" autoComplete="off" onSubmit={e => { e.preventDefault(); run('key', 'PUT', { key }, 'Stripe accepted the key.'); }}>
        <label>Add or replace a secret key<input className="input" type="password" autoComplete="new-password" required placeholder="sk_test_… or sk_live_…" value={key} onChange={e => setKey(e.target.value)} /></label>
        <p className="muted">You find it in Stripe under Developers &gt; API keys. A restricted key that may only write Checkout Sessions is safest.</p><Button type="submit" disabled={busy}>{busy ? 'Please wait…' : 'Save key'}</Button></form>}
    </Card>
  );
}

export function ManageBranch() {
  const { tab } = useParams();
  const { data: c, error, reload } = useApi('/kv/company');
  const { data: agents } = useApi('/agents', { sort: 'fullname', limit: 1000 });
  const { session } = useSession();
  const [edit, setEdit] = useState(false);
  const tabs = [['company-details', 'Company details'], ['agents', 'Agents'], ['tenant-documents', 'Tenant documents'], ['letter-templates', 'Letter templates'], ['integrations', 'Integrations'], ['export-data', 'Export data']].map(([k, l]) => ({ to: `${base}/agent-manage-company/${k}`, label: l }));
  if (!c) return <Loading error={error} reload={reload} />;
  const a = c.address || {}, bank = c.bankAccount || {}, isAdmin = session.user.isAdmin;
  return (
    <Page crumb={<><Link to={`${base}/agent_home`}>Home</Link>/Manage branch</>} title="Manage branch">
      <Tabs items={tabs} />
      {tab === 'company-details' && <>
        <Card title="Company details" extra={isAdmin && <Button variant="outline" onClick={() => setEdit(true)}>Edit company details</Button>}>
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
      {tab === 'tenant-documents' && <StandardDocuments isAdmin={isAdmin} />}
      {tab === 'letter-templates' && <LetterTemplates isAdmin={isAdmin} />}
      {tab === 'integrations' && <><GmailCard /><StripeCard isAdmin={isAdmin} /><TestServicesSetting isAdmin={isAdmin} /></>}
      {tab === 'export-data' && <Card title="Export data">
        <h3>Tenancies</h3><p>Export tenancy and property data from the branch you are currently logged into: <b>{c.name}</b>.</p>
        <a href="/api/export/tenancies.csv"><Button>Export</Button></a>
      </Card>}
      {edit && <Modal title="Edit company details" onClose={() => setEdit(false)}>
        <Form initial={{ name: c.name, registeredName: c.registeredName, phone: c.phone, email: c.email, tenancyContactEmail: c.tenancyContactEmail, line1: a.line1, line2: a.line2, line3: a.line3, postcode: a.postcode, scottishRegistrationNumber: c.scottishRegistrationNumber, welshRegistrationNumber: c.welshRegistrationNumber, accountName: bank.accountName, accountNumber: bank.accountNumber, accountSortCode: bank.accountSortCode }}
          fields={[['name', 'Company name', 'text', true], ['registeredName', 'Registered company name'], ['phone', 'Phone number'], ['email', 'Email', 'email'], ['tenancyContactEmail', 'Tenancy contact email', 'email'], ['line1', 'Address line 1'], ['line2', 'Address line 2'], ['line3', 'Town or city'], ['postcode', 'Postcode'],
            ['scottishRegistrationNumber', 'Registration number (Scotland)'], ['welshRegistrationNumber', 'Registration number (Wales)'], ['accountName', 'Client bank account name'], ['accountNumber', 'Client bank account number'], ['accountSortCode', 'Client bank account sort code']].map(([name, label, type, required]) => ({ name, label, type, required }))}
          onSubmit={async ({ line1, line2, line3, postcode, accountName, accountNumber, accountSortCode, ...v }) => { await api('/kv/company', { method: 'PUT', body: { ...v, address: { line1, line2, line3, postcode }, bankAccount: { accountName, accountNumber, accountSortCode } } }); setEdit(false); reload(); }} />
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
