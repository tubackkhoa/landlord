// smartprop.ai/admin: the list of agencies, each with its own subdomain and data.
import { useEffect, useState } from 'react';
import { FaExternalLinkAlt } from 'react-icons/fa';
import { Badge, Button, Card, DataTable, Form, FormField, Modal, Page } from '../components/ui';
import { ActivityLog } from '../components/ActivityLog';
import { api, fmtDate, useApi } from '../lib/api';
import '../crud.css';
import './platform.css';

const suggest = name => name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\b(ltd|limited|llp|plc)\b\.?/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 40);
const hostOf = sub => `${sub || '…'}.${location.host}`;

export default function PlatformAdmin() {
  const [signedIn, setSignedIn] = useState(null);
  useEffect(() => { api('/platform/me').then(m => setSignedIn(m.signedIn), () => setSignedIn(false)); }, []);
  if (signedIn == null) return null;
  return signedIn ? <Agencies onSignOut={async () => { await api('/platform/logout', { method: 'POST' }).catch(() => {}); setSignedIn(false); }} onExpired={() => setSignedIn(false)} /> : <Login onDone={() => setSignedIn(true)} />;
}

function Login({ onDone }) {
  return (
    <div className="platform-login">
      <Card title="Smart Props admin">
        <p className="muted">Sign in to manage agencies.</p>
        <Form submitLabel="Sign in" fields={[{ name: 'username', label: 'Username', required: true }, { name: 'password', label: 'Password', type: 'password', required: true }]}
          onSubmit={async v => { await api('/platform/login', { method: 'POST', body: v }); onDone(); }} />
      </Card>
    </div>
  );
}

function Agencies({ onSignOut, onExpired }) {
  const { data, error, reload } = useApi('/platform/agencies');
  const [q, setQ] = useState(''), [dialog, setDialog] = useState(null); // { kind, agency?, login?, password?, isNew? }
  useEffect(() => { if (error?.message === 'not signed in') onExpired(); }, [error]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => setDialog(null), done = next => { setDialog(next || null); reload(); };
  const find = q.trim().toLowerCase(), rows = data?.filter(a => [a.name, a.subdomain, a.email].some(x => x.toLowerCase().includes(find)));
  const open = kind => agency => setDialog({ kind, agency });
  return (
    <div className="platform">
      <header className="platform-bar"><b>Smart Props admin</b><Button variant="ghost" onClick={onSignOut}>Sign out</Button></header>
      <Page title="Agencies" sub="Each agency has its own address, accounts and data." actions={<Button onClick={() => setDialog({ kind: 'add' })}>Add agency</Button>}>
        <Card>
          <div className="toolbar"><input className="input" aria-label="Search agencies" placeholder="Search..." value={q} onChange={e => setQ(e.target.value)} /></div>
          {error && <p className="error" role="alert">{error.message}</p>}
          <DataTable rows={rows} loading={!data && !error} empty={find ? 'No agency matches your search' : 'No agencies yet'} columns={[
            { key: 'n', title: 'Agency', render: a => <><b>{a.name}</b><div className="sub">{a.email}</div></> },
            { key: 'u', title: 'Address', render: a => (a.active ? <><a href={a.url} target="_blank" rel="noreferrer">{hostOf(a.subdomain)} <FaExternalLinkAlt size={11} /></a><div className="sub"><a href={a.url + '/admin'} target="_blank" rel="noreferrer">Agency admin</a></div></> : <span className="muted">{hostOf(a.subdomain)}</span>) },
            { key: 's', title: 'Status', render: a => <Badge tone={a.active ? 'green' : 'red'}>{a.active ? 'Active' : 'Suspended'}</Badge> },
            { key: 'c', title: 'Agents', render: a => a.counts.agents }, { key: 'l', title: 'Landlords', render: a => a.counts.landlords }, { key: 'p', title: 'Properties', render: a => a.counts.properties }, { key: 't', title: 'Tenancies', render: a => a.counts.tenancies },
            { key: 'd', title: 'Added', render: a => fmtDate(a.createdAt) },
            { key: 'a', title: '', render: a => <span className="platform-actions">
              <Button variant="ghost sm" onClick={() => open('edit')(a)}>Edit</Button><Button variant="ghost sm" onClick={() => open('admins')(a)}>Admins</Button>
              <Button variant="ghost sm" onClick={() => open('status')(a)}>{a.active ? 'Suspend' : 'Activate'}</Button><Button variant="ghost sm" onClick={() => open('delete')(a)}>Delete</Button></span> },
          ]} />
        </Card>
      </Page>
      {dialog?.kind === 'add' && <AgencyDialog onClose={close} onDone={done} />}
      {dialog?.kind === 'edit' && <AgencyDialog agency={dialog.agency} onClose={close} onDone={done} />}
      {dialog?.kind === 'admins' && <AdminsDialog agency={dialog.agency} onClose={close} onDone={done} />}
      {dialog?.kind === 'status' && <StatusDialog agency={dialog.agency} onClose={close} onDone={done} />}
      {dialog?.kind === 'delete' && <DeleteDialog agency={dialog.agency} onClose={close} onDone={done} />}
      {dialog?.kind === 'credentials' && <Credentials {...dialog} onClose={dialog.isNew ? close : () => done({ kind: 'admins', agency: dialog.agency })} />}
    </div>
  );
}

function AgencyDialog({ agency, onClose, onDone }) {
  const [v, setV] = useState(agency ? { name: agency.name, subdomain: agency.subdomain, email: agency.email, phone: agency.phone } : { name: '', subdomain: '' });
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const set = (k, x) => setV(o => ({ ...o, [k]: k === 'subdomain' ? x.toLowerCase().trim() : x, ...(k === 'name' && !agency && o.subdomain === suggest(o.name) && { subdomain: suggest(x) }) }));
  const field = (name, label, type, required) => <FormField f={{ name, label, type, required }} value={v[name]} set={x => set(name, x)} />;
  const submit = async e => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const out = await api('/platform/agencies' + (agency ? '/' + agency.id : ''), { method: agency ? 'PUT' : 'POST', body: v });
      onDone(agency ? null : { kind: 'credentials', isNew: true, ...out });
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <Modal title={agency ? 'Edit agency' : 'Add agency'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {field('name', 'Agency name', 'text', true)}
        <div>{field('subdomain', 'Subdomain', 'text', true)}<div className="muted platform-address">{location.protocol}//{hostOf(v.subdomain)}</div></div>
        {agency && v.subdomain !== agency.subdomain && <p className="platform-warning">{hostOf(agency.subdomain)} will stop working, including links already emailed to tenants. Everyone at this agency will have to sign in again.</p>}
        {field('email', agency ? 'Contact email' : 'Contact email (empty = same as the admin)', 'email')}
        {field('phone', 'Phone')}
        {!agency && <><h3>First super admin</h3><p className="muted">This person can sign in straight away and add the agency's agents, admins and other super admins.</p>{field('adminName', 'Full name', 'text', true)}{field('adminEmail', 'Email (used to sign in)', 'email', true)}</>}
        {err && <p className="error" role="alert">{err}</p>}
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : agency ? 'Save changes' : 'Create agency'}</Button>
      </form>
    </Modal>
  );
}

const StatusDialog = ({ agency, onClose, onDone }) => (
  <Modal title={agency.active ? 'Suspend agency' : 'Activate agency'} onClose={onClose}>
    <p>{agency.active ? <><b>{agency.name}</b>'s site will show “Page not found” to everyone until you activate it again. Its data is kept.</> : <><b>{agency.name}</b>'s site will work again with all of its data.</>}</p>
    <Form fields={[]} submitLabel={agency.active ? 'Suspend' : 'Activate'} onSubmit={async () => { await api(`/platform/agencies/${agency.id}`, { method: 'PUT', body: { active: !agency.active } }); onDone(); }} />
  </Modal>
);

const DeleteDialog = ({ agency, onClose, onDone }) => (
  <Modal title="Delete agency" onClose={onClose}>
    <p>This removes <b>{agency.name}</b> with its {agency.counts.landlords} landlords, {agency.counts.properties} properties and {agency.counts.tenancies} tenancies. You can't undo it here. To only close the site, suspend it instead.</p>
    <Form fields={[{ name: 'subdomain', label: `Type “${agency.subdomain}” to confirm`, required: true }]} submitLabel="Delete agency" onSubmit={async v => { await api(`/platform/agencies/${agency.id}`, { method: 'DELETE', body: v }); onDone(); }} />
  </Modal>
);

// The super admin manages an agency's admins, not its other agents or its data
const STEPS = {
  off: a => ({ title: 'Turn off access', submit: 'Turn off', text: 'is signed out now and can\'t sign in until access is turned on again.', body: { active: false } }),
  on: a => ({ title: 'Turn on access', submit: 'Turn on', text: 'can sign in again with their existing password.', body: { active: true } }),
  demote: a => ({ title: 'Remove admin rights', submit: 'Remove admin rights', text: a.active ? 'can still sign in as an agent, but no longer manages accounts.' : 'is no longer an admin. Their access stays turned off.', body: { level: 'agent' } }),
  reset: a => ({ title: 'Reset password', submit: 'Reset password', text: 'is signed out everywhere and gets a new temporary password.' }),
};
function AdminsDialog({ agency, onClose, onDone }) {
  const path = `/platform/agencies/${agency.id}/admins`, { data, error, reload } = useApi(path);
  const [step, setStep] = useState(null), [note, setNote] = useState(''); // step: { kind, a? }
  const back = text => { setStep(null); setNote(text || ''); reload(); };
  const password = out => onDone({ kind: 'credentials', agency, ...out });
  const go = (kind, a) => { setNote(''); setStep({ kind, a }); };
  if (step?.kind === 'add') return (
    <Modal title={`Add a super admin to ${agency.name}`} onClose={() => back()}>
      <p className="muted">If this person already has a login at the agency, they become a super admin and keep their password.</p>
      <Form submitLabel="Add super admin" fields={[{ name: 'name', label: 'Full name', required: true }, { name: 'email', label: 'Email (used to sign in)', type: 'email', required: true }]}
        onSubmit={async v => { const out = await api(path, { method: 'POST', body: v }); out.existing ? back(`${v.name} is now a super admin and signs in as ${out.login} with their existing password.`) : password(out); }} />
    </Modal>
  );
  if (step) {
    const { a, kind } = step, s = STEPS[kind](a);
    return <Modal title={s.title} onClose={() => back()}><p><b>{a.name}</b> ({a.login}) {s.text}</p>
      <Form fields={[]} submitLabel={s.submit} onSubmit={async () => { const out = await api(`${path}/${a.id}${kind === 'reset' ? '/password' : ''}`, s.body ? { method: 'PUT', body: s.body } : { method: 'POST' }); s.body ? back() : password(out); }} /></Modal>;
  }
  return (
    <Modal wide title={`Admins of ${agency.name}`} onClose={onClose}>
      <div className="platform-admins">
        <p className="muted">The agency's super admins choose its admins themselves. Use this when they can't, for example when nobody can sign in. You can't see the agency's agents, landlords or tenants here.</p>
        {error && <p className="error" role="alert">{error.message}</p>}{note && <p role="status">{note}</p>}
        <DataTable rows={data?.admins} loading={!data && !error} empty="No admins" columns={[
          { key: 'n', title: 'Admin', render: a => <><b>{a.name}</b> {a.level === 'super' && <Badge tone="blue">Super admin</Badge>}<div className="sub">Signs in as {a.login}</div></> },
          { key: 's', title: 'Access', render: a => <><Badge tone={a.active ? 'green' : 'grey'}>{a.active ? 'Active' : 'Turned off'}</Badge>{a.active && a.mustChangePassword && <div className="sub">Temporary password</div>}</> },
          { key: 'l', title: 'Last sign-in', render: a => (a.lastLoginAt ? fmtDate(a.lastLoginAt) : 'Never') },
          { key: 'a', title: '', render: a => <span className="platform-actions">{a.active && <Button variant="ghost sm" onClick={() => go('reset', a)}>Reset password</Button>}<Button variant="ghost sm" onClick={() => go(a.active ? 'off' : 'on', a)}>{a.active ? 'Turn off' : 'Turn on'}</Button><Button variant="ghost sm" onClick={() => go('demote', a)}>Remove admin rights</Button></span> }]} />
        <div><Button onClick={() => go('add')}>Add super admin</Button></div>
        <ActivityLog entries={data?.log} sub="Changes to this agency and its admins in the last year. The agency's admins see them too." />
      </div>
    </Modal>
  );
}

// Not a Modal: a click outside must not lose a password that is shown only once
function Credentials({ agency, login, password, isNew, onClose }) {
  const [copied, setCopied] = useState('');
  const url = `${agency.url}/admin`;
  const copy = () => navigator.clipboard.writeText(`${url}\nUsername: ${login}\nPassword: ${password}`).then(() => setCopied('Copied'), () => setCopied('Select the text and copy it'));
  return (
    <div className="modal-bg">
      <div className="modal" role="dialog" aria-label="Sign-in details">
        <div className="card-head"><h2>{isNew ? `${agency.name} is live` : 'New password'}</h2></div>
        <p>Send these details to the admin. The password is shown only once, and they choose their own when they first sign in.</p>
        <dl className="platform-credentials"><dt>Address</dt><dd><a href={url} target="_blank" rel="noreferrer">{url}</a></dd><dt>Username</dt><dd>{login}</dd><dt>Password</dt><dd><code>{password}</code></dd></dl>
        <div className="platform-buttons"><Button onClick={copy}>Copy details</Button><Button variant="outline" onClick={onClose}>Done</Button><span role="status">{copied}</span></div>
      </div>
    </div>
  );
}
