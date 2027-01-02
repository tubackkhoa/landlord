import { useState } from 'react';
import { ChangePassword } from '../auth/ChangePassword';
import { ActivityLog } from '../components/ActivityLog';
import { Badge, Button, Card, DataTable, Form, Modal, Page, Tabs } from '../components/ui';
import { api, fmtDate, useApi } from '../lib/api';
import { Appearance } from './Appearance';
import { SiteDetails } from './SiteDetails';

export const f = (name, label, type, extra) => ({ name, label, type, ...extra });
const NEW_PASSWORD = f('password', 'Password (leave empty to generate one)', 'text', { autoComplete: 'off' });
const PERSON = [
  f('name', 'Full name', 'text', { required: true }),
  f('email', 'Email', 'email', { required: true }),
  f('jobRole', 'Job role (optional)'),
];
const LOGIN = f('login', 'Username or email used to sign in', 'text', { required: true, autoComplete: 'off' });
const ROLE = f('level', 'Role', 'select', {
  required: true,
  options: [
    ['agent', 'Agent'],
    ['admin', 'Admin: also manages agent accounts'],
    ['super', 'Super admin: also chooses admins and super admins'],
  ],
});

export function People({ onLook }) {
  const { data, error, reload: reloadPeople } = useApi('/admin/people'),
    { data: log, reload: reloadLog } = useApi('/admin/log');
  const reload = () => {
    reloadPeople();
    reloadLog();
  };
  const [tab, setTab] = useState('accounts'),
    [dialog, setDialog] = useState(null); // { kind, p?, password? }
  const close = () => setDialog(null);
  if (error)
    return (
      <Page>
        <p className="error" role="alert">
          {error.message}
        </p>
      </Page>
    );
  if (!data)
    return (
      <Page>
        <p>Loading…</p>
      </Page>
    );
  const c = data.counts,
    p = dialog?.p;
  const manages = x => x.id === data.me || data.isSuper || x.level === 'agent',
    role = data.isSuper ? [ROLE] : []; // the server checks this too
  const url = x => `/admin/people/${x.id}`;
  // runs a request, then shows the generated password if there is one
  const run = async (path, method, body) => {
    const r = await api(path, { method, body });
    reload();
    setDialog(r.password ? { kind: 'password', p: r.person, password: r.password } : null);
  };
  const actions = x =>
    manages(x) && (
      <span className="row-actions">
        <Button variant="ghost sm" onClick={() => setDialog({ kind: 'edit', p: x })}>
          Edit
        </Button>
        {x.id === data.me && (
          <Button variant="ghost sm" onClick={() => setDialog({ kind: 'own' })}>
            Change password
          </Button>
        )}
        {!x.hasAccount ? (
          <Button variant="ghost sm" onClick={() => setDialog({ kind: 'access', p: x })}>
            Give access
          </Button>
        ) : (
          x.id !== data.me && (
            <>
              <Button variant="ghost sm" onClick={() => setDialog({ kind: 'reset', p: x })}>
                Reset password
              </Button>
              <Button variant="ghost sm" onClick={() => setDialog({ kind: 'toggle', p: x })}>
                {x.active ? 'Turn off' : 'Turn on'}
              </Button>
            </>
          )
        )}
        {x.id !== data.me && (
          <Button variant="ghost sm" onClick={() => setDialog({ kind: 'delete', p: x })}>
            Delete
          </Button>
        )}
      </span>
    );
  return (
    <Page
      title={{ accounts: 'Accounts', look: 'Appearance', details: 'Site details' }[tab]}
      sub={
        tab === 'accounts' &&
        "Everyone here shares this agency's landlords, tenants and properties. Admins also manage agent accounts, and super admins choose the admins."
      }
    >
      {data.isSuper && (
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { key: 'accounts', label: 'Accounts' },
            { key: 'look', label: 'Appearance' },
            { key: 'details', label: 'Site details' },
          ]}
        />
      )}
      {tab === 'details' ? (
        <SiteDetails onSaved={reloadLog} />
      ) : tab === 'look' ? (
        <Appearance
          onSaved={() => {
            reloadLog();
            onLook();
          }}
        />
      ) : (
        <>
          <div className="admin-counts">
            {[
              ['Landlords', c.landlords],
              ['Tenants', c.tenants],
              ['Tenancies', c.tenancies],
              ['Properties', c.properties],
            ].map(([l, n]) => (
              <Card key={l}>
                <b>{n}</b>
                <span className="muted">{l}</span>
              </Card>
            ))}
          </div>
          {[
            ['Admins', true, 'Add admin', 'No admins'],
            ['Agents', false, 'Add agent', 'No agents yet'],
          ].map(([title, isAdmin, add, empty]) => (
            <Card
              key={title}
              title={title}
              extra={
                (data.isSuper || !isAdmin) && (
                  <Button onClick={() => setDialog({ kind: 'add', level: isAdmin ? 'admin' : 'agent', title: add })}>
                    {add}
                  </Button>
                )
              }
            >
              <DataTable
                rows={data.people.filter(x => (x.level !== 'agent') === isAdmin)}
                empty={empty}
                columns={[
                  {
                    key: 'n',
                    title: 'Name',
                    render: x => (
                      <>
                        <div>
                          {x.name}
                          {x.id === data.me && ' (you)'} {x.level === 'super' && <Badge tone="blue">Super admin</Badge>}
                        </div>
                        <div className="sub">
                          {x.email || 'No email'}
                          {x.jobRole && ` · ${x.jobRole}`}
                        </div>
                        {x.login && x.login.toLowerCase() !== x.email.toLowerCase() && (
                          <div className="sub">Signs in as {x.login}</div>
                        )}
                      </>
                    ),
                  },
                  {
                    key: 's',
                    title: 'Access',
                    render: x => (
                      <>
                        <Badge tone={x.active ? 'green' : 'grey'}>
                          {x.active ? 'Active' : x.hasAccount ? 'Turned off' : 'No access'}
                        </Badge>
                        {x.active && x.mustChangePassword && <div className="sub">Temporary password</div>}
                      </>
                    ),
                  },
                  {
                    key: 'l',
                    title: 'Last sign-in',
                    render: x => (x.lastLoginAt ? fmtDate(x.lastLoginAt) : x.hasAccount ? 'Never' : '-'),
                  },
                  { key: 'a', title: '', render: actions },
                ]}
              />
            </Card>
          ))}
          <ActivityLog
            entries={log}
            sub="Changes to this agency's accounts in the last year, including changes made by the Smart Props platform."
          />
        </>
      )}
      {dialog?.kind === 'add' && (
        <Modal title={dialog.title} onClose={close}>
          <p className="muted">They sign in with their email address.</p>
          <Form
            submitLabel={dialog.title}
            initial={{ level: dialog.level }}
            fields={[...PERSON, ...role, NEW_PASSWORD]}
            onSubmit={v => run('/admin/people', 'POST', v)}
          />
        </Modal>
      )}
      {dialog?.kind === 'edit' && (
        <Modal title={`Edit ${p.name}`} onClose={close}>
          <Form
            submitLabel="Save changes"
            initial={{ name: p.name, email: p.email, jobRole: p.jobRole, login: p.login, level: p.level }}
            fields={[...PERSON, ...(p.hasAccount ? [LOGIN, ...role] : [])]}
            onSubmit={async v => {
              await run(url(p), 'PUT', {
                name: v.name,
                email: v.email,
                jobRole: v.jobRole,
                ...(p.hasAccount && {
                  ...(data.isSuper && { level: v.level }),
                  ...(v.login !== p.login && { login: v.login }),
                }),
              });
              if (p.id === data.me) location.reload();
            }}
          />
        </Modal>
      )}
      {dialog?.kind === 'access' && (
        <Modal title={`Give ${p.name} access`} onClose={close}>
          <p className="muted">
            {p.email ? `They sign in with ${p.email}.` : 'Add an email address for this person first.'}
          </p>
          {p.email && (
            <Form
              submitLabel="Give access"
              initial={{ level: 'agent' }}
              fields={[...role, NEW_PASSWORD]}
              onSubmit={v => run(url(p) + '/access', 'POST', v)}
            />
          )}
        </Modal>
      )}
      {dialog?.kind === 'reset' && (
        <Modal title="Reset password" onClose={close}>
          <p>
            <b>{p.name}</b> is signed out everywhere and needs the new password to sign in again.
          </p>
          <Form
            submitLabel="Reset password"
            fields={[NEW_PASSWORD]}
            onSubmit={v => run(url(p) + '/password', 'POST', v)}
          />
        </Modal>
      )}
      {dialog?.kind === 'toggle' && (
        <Modal title={p.active ? 'Turn off access' : 'Turn on access'} onClose={close}>
          <p>
            {p.active ? (
              <>
                <b>{p.name}</b> is signed out now and can't sign in until you turn access on again.
              </>
            ) : (
              <>
                <b>{p.name}</b> can sign in again with their existing password.
              </>
            )}
          </p>
          <Form
            fields={[]}
            submitLabel={p.active ? 'Turn off' : 'Turn on'}
            onSubmit={() => run(url(p), 'PUT', { active: !p.active })}
          />
        </Modal>
      )}
      {dialog?.kind === 'delete' && (
        <Modal title={`Delete ${p.name}`} onClose={close}>
          <p>
            Delete <b>{p.name}</b>? They can no longer sign in. Landlords, tenants and properties stay. This cannot be
            undone.
          </p>
          <Form fields={[]} submitLabel="Delete" onSubmit={() => run(url(p), 'DELETE')} />
        </Modal>
      )}
      {dialog?.kind === 'own' && (
        <ChangePassword
          onClose={close}
          onDone={() => {
            reload();
            setDialog({ kind: 'changed' });
          }}
        />
      )}
      {dialog?.kind === 'changed' && (
        <Modal title="Password changed" onClose={close}>
          <p>Your other devices were signed out. Use the new password from now on.</p>
          <Button onClick={close}>Done</Button>
        </Modal>
      )}
      {dialog?.kind === 'password' && <OneTimePassword {...dialog} onClose={close} />}
    </Page>
  );
}

function OneTimePassword({ p, password, onClose }) {
  const [copied, setCopied] = useState(false);
  const text = `${location.origin}\nSign in as: ${p.login}\nPassword: ${password}`;
  return (
    <Modal title="Password created" onClose={onClose}>
      <p>
        Send these details to {p.name} yourself. The password is shown only now. They choose their own when they first
        sign in.
      </p>
      <pre className="admin-secret">{text}</pre>
      <div className="admin-actions">
        <Button
          onClick={() =>
            navigator.clipboard.writeText(text).then(
              () => setCopied(true),
              () => {},
            )
          }
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button variant="outline" onClick={onClose}>
          Done
        </Button>
      </div>
    </Modal>
  );
}
