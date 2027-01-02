import { useEffect, useState } from 'react';
import { FaExternalLinkAlt } from 'react-icons/fa';
import { Badge, Button, Card, DataTable, Form, FormField, Modal, Page } from '../components/ui';
import { api, fmtDate, useApi } from '../lib/api';
import { AdminsDialog, Credentials } from './AdminsDialog';

const suggest = name =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\b(ltd|limited|llp|plc)\b\.?/g, '')
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 40);
const hostOf = sub => `${sub || '…'}.${location.host}`;

export function Agencies({ onSignOut, onExpired }) {
  const { data, error, reload } = useApi('/platform/agencies');
  const [q, setQ] = useState(''),
    [dialog, setDialog] = useState(null); // { kind, agency?, login?, password?, isNew? }
  useEffect(() => {
    if (error?.message === 'not signed in') onExpired();
  }, [error]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => setDialog(null),
    done = next => {
      setDialog(next || null);
      reload();
    };
  const find = q.trim().toLowerCase(),
    rows = data?.filter(a => [a.name, a.subdomain, a.email].some(x => x.toLowerCase().includes(find)));
  const open = kind => agency => setDialog({ kind, agency });
  return (
    <div className="platform">
      <header className="platform-bar">
        <b>Smart Props admin</b>
        <Button variant="ghost" onClick={onSignOut}>
          Sign out
        </Button>
      </header>
      <Page
        title="Agencies"
        sub="Each agency has its own address, accounts and data."
        actions={<Button onClick={() => setDialog({ kind: 'add' })}>Add agency</Button>}
      >
        <Card>
          <div className="toolbar">
            <input
              className="input"
              aria-label="Search agencies"
              placeholder="Search..."
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </div>
          {error && (
            <p className="error" role="alert">
              {error.message}
            </p>
          )}
          <DataTable
            rows={rows}
            loading={!data && !error}
            empty={find ? 'No agency matches your search' : 'No agencies yet'}
            columns={[
              {
                key: 'n',
                title: 'Agency',
                render: a => (
                  <>
                    <b>{a.name}</b>
                    <div className="sub">{a.email}</div>
                  </>
                ),
              },
              {
                key: 'u',
                title: 'Address',
                render: a =>
                  a.active ? (
                    <>
                      <a href={a.url} target="_blank" rel="noreferrer">
                        {hostOf(a.subdomain)} <FaExternalLinkAlt size={11} />
                      </a>
                      <div className="sub">
                        <a href={a.url + '/admin'} target="_blank" rel="noreferrer">
                          Agency admin
                        </a>
                      </div>
                    </>
                  ) : (
                    <span className="muted">{hostOf(a.subdomain)}</span>
                  ),
              },
              {
                key: 's',
                title: 'Status',
                render: a => <Badge tone={a.active ? 'green' : 'red'}>{a.active ? 'Active' : 'Suspended'}</Badge>,
              },
              { key: 'c', title: 'Agents', render: a => a.counts.agents },
              { key: 'l', title: 'Landlords', render: a => a.counts.landlords },
              { key: 'p', title: 'Properties', render: a => a.counts.properties },
              { key: 't', title: 'Tenancies', render: a => a.counts.tenancies },
              { key: 'd', title: 'Added', render: a => fmtDate(a.createdAt) },
              {
                key: 'a',
                title: '',
                render: a => (
                  <span className="platform-actions">
                    <Button variant="ghost sm" onClick={() => open('edit')(a)}>
                      Edit
                    </Button>
                    <Button variant="ghost sm" onClick={() => open('admins')(a)}>
                      Admins
                    </Button>
                    <Button variant="ghost sm" onClick={() => open('status')(a)}>
                      {a.active ? 'Suspend' : 'Activate'}
                    </Button>
                    <Button variant="ghost sm" onClick={() => open('delete')(a)}>
                      Delete
                    </Button>
                  </span>
                ),
              },
            ]}
          />
        </Card>
      </Page>
      {dialog?.kind === 'add' && <AgencyDialog onClose={close} onDone={done} />}
      {dialog?.kind === 'edit' && <AgencyDialog agency={dialog.agency} onClose={close} onDone={done} />}
      {dialog?.kind === 'admins' && <AdminsDialog agency={dialog.agency} onClose={close} onDone={done} />}
      {dialog?.kind === 'status' && <StatusDialog agency={dialog.agency} onClose={close} onDone={done} />}
      {dialog?.kind === 'delete' && <DeleteDialog agency={dialog.agency} onClose={close} onDone={done} />}
      {dialog?.kind === 'credentials' && (
        <Credentials
          {...dialog}
          onClose={dialog.isNew ? close : () => done({ kind: 'admins', agency: dialog.agency })}
        />
      )}
    </div>
  );
}

function AgencyDialog({ agency, onClose, onDone }) {
  const [v, setV] = useState(
    agency
      ? { name: agency.name, subdomain: agency.subdomain, email: agency.email, phone: agency.phone }
      : { name: '', subdomain: '' },
  );
  const [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
  const set = (k, x) =>
    setV(o => ({
      ...o,
      [k]: k === 'subdomain' ? x.toLowerCase().trim() : x,
      ...(k === 'name' && !agency && o.subdomain === suggest(o.name) && { subdomain: suggest(x) }),
    }));
  const field = (name, label, type, required) => (
    <FormField f={{ name, label, type, required }} value={v[name]} set={x => set(name, x)} />
  );
  const submit = async e => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const out = await api('/platform/agencies' + (agency ? '/' + agency.id : ''), {
        method: agency ? 'PUT' : 'POST',
        body: v,
      });
      onDone(agency ? null : { kind: 'credentials', isNew: true, ...out });
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  return (
    <Modal title={agency ? 'Edit agency' : 'Add agency'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {field('name', 'Agency name', 'text', true)}
        <div>
          {field('subdomain', 'Subdomain', 'text', true)}
          <div className="muted platform-address">
            {location.protocol}//{hostOf(v.subdomain)}
          </div>
        </div>
        {agency && v.subdomain !== agency.subdomain && (
          <p className="platform-warning">
            {hostOf(agency.subdomain)} will stop working, including links already emailed to tenants. Everyone at this
            agency will have to sign in again.
          </p>
        )}
        {field('email', agency ? 'Contact email' : 'Contact email (empty = same as the admin)', 'email')}
        {field('phone', 'Phone')}
        {!agency && (
          <>
            <h3>First super admin</h3>
            <p className="muted">
              This person can sign in straight away and add the agency's agents, admins and other super admins.
            </p>
            {field('adminName', 'Full name', 'text', true)}
            {field('adminEmail', 'Email (used to sign in)', 'email', true)}
          </>
        )}
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : agency ? 'Save changes' : 'Create agency'}
        </Button>
      </form>
    </Modal>
  );
}

const StatusDialog = ({ agency, onClose, onDone }) => (
  <Modal title={agency.active ? 'Suspend agency' : 'Activate agency'} onClose={onClose}>
    <p>
      {agency.active ? (
        <>
          <b>{agency.name}</b>'s site will show “Page not found” to everyone until you activate it again. Its data is
          kept.
        </>
      ) : (
        <>
          <b>{agency.name}</b>'s site will work again with all of its data.
        </>
      )}
    </p>
    <Form
      fields={[]}
      submitLabel={agency.active ? 'Suspend' : 'Activate'}
      onSubmit={async () => {
        await api(`/platform/agencies/${agency.id}`, { method: 'PUT', body: { active: !agency.active } });
        onDone();
      }}
    />
  </Modal>
);

const DeleteDialog = ({ agency, onClose, onDone }) => (
  <Modal title="Delete agency" onClose={onClose}>
    <p>
      This removes <b>{agency.name}</b> with its {agency.counts.landlords} landlords, {agency.counts.properties}{' '}
      properties and {agency.counts.tenancies} tenancies. You can't undo it here. To only close the site, suspend it
      instead.
    </p>
    <Form
      fields={[{ name: 'subdomain', label: `Type “${agency.subdomain}” to confirm`, required: true }]}
      submitLabel="Delete agency"
      onSubmit={async v => {
        await api(`/platform/agencies/${agency.id}`, { method: 'DELETE', body: v });
        onDone();
      }}
    />
  </Modal>
);
