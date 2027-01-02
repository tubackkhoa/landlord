import { useState } from 'react';
import { ActivityLog } from '../components/ActivityLog';
import { Badge, Button, DataTable, Form, Modal } from '../components/ui';
import { api, fmtDate, useApi } from '../lib/api';

// The super admin manages an agency's admins, not its other agents or its data
const STEPS = {
  off: () => ({
    title: 'Turn off access',
    submit: 'Turn off',
    text: "is signed out now and can't sign in until access is turned on again.",
    body: { active: false },
  }),
  on: () => ({
    title: 'Turn on access',
    submit: 'Turn on',
    text: 'can sign in again with their existing password.',
    body: { active: true },
  }),
  demote: a => ({
    title: 'Remove admin rights',
    submit: 'Remove admin rights',
    text: a.active
      ? 'can still sign in as an agent, but no longer manages accounts.'
      : 'is no longer an admin. Their access stays turned off.',
    body: { level: 'agent' },
  }),
  reset: () => ({
    title: 'Reset password',
    submit: 'Reset password',
    text: 'is signed out everywhere and gets a new temporary password.',
  }),
};

export function AdminsDialog({ agency, onClose, onDone }) {
  const path = `/platform/agencies/${agency.id}/admins`,
    { data, error, reload } = useApi(path);
  const [step, setStep] = useState(null),
    [note, setNote] = useState(''); // step: { kind, a? }
  const back = text => {
    setStep(null);
    setNote(text || '');
    reload();
  };
  const password = out => onDone({ kind: 'credentials', agency, ...out });
  const go = (kind, a) => {
    setNote('');
    setStep({ kind, a });
  };
  if (step?.kind === 'add')
    return (
      <Modal title={`Add a super admin to ${agency.name}`} onClose={() => back()}>
        <p className="muted">
          If this person already has a login at the agency, they become a super admin and keep their password.
        </p>
        <Form
          submitLabel="Add super admin"
          fields={[
            { name: 'name', label: 'Full name', required: true },
            { name: 'email', label: 'Email (used to sign in)', type: 'email', required: true },
          ]}
          onSubmit={async v => {
            const out = await api(path, { method: 'POST', body: v });
            out.existing
              ? back(`${v.name} is now a super admin and signs in as ${out.login} with their existing password.`)
              : password(out);
          }}
        />
      </Modal>
    );
  if (step) {
    const { a, kind } = step,
      s = STEPS[kind](a);
    return (
      <Modal title={s.title} onClose={() => back()}>
        <p>
          <b>{a.name}</b> ({a.login}) {s.text}
        </p>
        <Form
          fields={[]}
          submitLabel={s.submit}
          onSubmit={async () => {
            const out = await api(
              `${path}/${a.id}${kind === 'reset' ? '/password' : ''}`,
              s.body ? { method: 'PUT', body: s.body } : { method: 'POST' },
            );
            s.body ? back() : password(out);
          }}
        />
      </Modal>
    );
  }
  return (
    <Modal wide title={`Admins of ${agency.name}`} onClose={onClose}>
      <div className="platform-admins">
        <p className="muted">
          The agency's super admins choose its admins themselves. Use this when they can't, for example when nobody can
          sign in. You can't see the agency's agents, landlords or tenants here.
        </p>
        {error && (
          <p className="error" role="alert">
            {error.message}
          </p>
        )}
        {note && <p role="status">{note}</p>}
        <DataTable
          rows={data?.admins}
          loading={!data && !error}
          empty="No admins"
          columns={[
            {
              key: 'n',
              title: 'Admin',
              render: a => (
                <>
                  <b>{a.name}</b> {a.level === 'super' && <Badge tone="blue">Super admin</Badge>}
                  <div className="sub">Signs in as {a.login}</div>
                </>
              ),
            },
            {
              key: 's',
              title: 'Access',
              render: a => (
                <>
                  <Badge tone={a.active ? 'green' : 'grey'}>{a.active ? 'Active' : 'Turned off'}</Badge>
                  {a.active && a.mustChangePassword && <div className="sub">Temporary password</div>}
                </>
              ),
            },
            { key: 'l', title: 'Last sign-in', render: a => (a.lastLoginAt ? fmtDate(a.lastLoginAt) : 'Never') },
            {
              key: 'a',
              title: '',
              render: a => (
                <span className="platform-actions">
                  {a.active && (
                    <Button variant="ghost sm" onClick={() => go('reset', a)}>
                      Reset password
                    </Button>
                  )}
                  <Button variant="ghost sm" onClick={() => go(a.active ? 'off' : 'on', a)}>
                    {a.active ? 'Turn off' : 'Turn on'}
                  </Button>
                  <Button variant="ghost sm" onClick={() => go('demote', a)}>
                    Remove admin rights
                  </Button>
                </span>
              ),
            },
          ]}
        />
        <div>
          <Button onClick={() => go('add')}>Add super admin</Button>
        </div>
        <ActivityLog
          entries={data?.log}
          sub="Changes to this agency and its admins in the last year. The agency's admins see them too."
        />
      </div>
    </Modal>
  );
}

// Not a Modal: a click outside must not lose a password that is shown only once
export function Credentials({ agency, login, password, isNew, onClose }) {
  const [copied, setCopied] = useState('');
  const url = `${agency.url}/admin`;
  const copy = () =>
    navigator.clipboard.writeText(`${url}\nUsername: ${login}\nPassword: ${password}`).then(
      () => setCopied('Copied'),
      () => setCopied('Select the text and copy it'),
    );
  return (
    <div className="modal-bg">
      <div className="modal" role="dialog" aria-label="Sign-in details">
        <div className="card-head">
          <h2>{isNew ? `${agency.name} is live` : 'New password'}</h2>
        </div>
        <p>
          Send these details to the admin. The password is shown only once, and they choose their own when they first
          sign in.
        </p>
        <dl className="platform-credentials">
          <dt>Address</dt>
          <dd>
            <a href={url} target="_blank" rel="noreferrer">
              {url}
            </a>
          </dd>
          <dt>Username</dt>
          <dd>{login}</dd>
          <dt>Password</dt>
          <dd>
            <code>{password}</code>
          </dd>
        </dl>
        <div className="platform-buttons">
          <Button onClick={copy}>Copy details</Button>
          <Button variant="outline" onClick={onClose}>
            Done
          </Button>
          <span role="status">{copied}</span>
        </div>
      </div>
    </div>
  );
}
