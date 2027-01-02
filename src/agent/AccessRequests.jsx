// "Waiting for approval": people who signed in with Google/Facebook but have no record yet. Renders nothing when empty.
import { useState } from 'react';
import { Badge, Button, Card, FormField, Modal } from '../components/ui';
import { api, fmtDate, titleCase, useApi } from '../lib/api';

export function AccessRequests({ role, onApproved }) {
  const { data, reload } = useApi('/access-requests', { role });
  const [open, setOpen] = useState(null);
  const [err, setErr] = useState('');
  if (!data?.length) return null;
  const act = async (r, path, method = 'POST') => {
    setErr('');
    try {
      await api(`/access-requests/${r.id}${path}`, { method });
    } catch (e) {
      setErr(e.message);
    }
    reload();
  };
  return (
    <Card
      title="Sign-in requests"
      extra={<Badge tone="amber">{data.filter(r => r.status === 'pending').length} waiting</Badge>}
    >
      <p className="muted">
        These people signed in but don't match any record. They can't see anything until you approve them.
      </p>
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      {data.map(r => (
        <div key={r.id} className="reminder access-row">
          <span>
            <b>{r.name || r.email}</b>
            <div className="sub">
              {r.email} · {titleCase(r.role)} · {titleCase(r.provider)} · {fmtDate(r.created_at)}
            </div>
          </span>
          {r.status === 'declined' && <Badge tone="red">Declined</Badge>}
          <Button onClick={() => setOpen(r)}>Approve</Button>
          {r.status === 'pending' ? (
            <Button variant="outline" onClick={() => act(r, '/decline')}>
              Decline
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => act(r, '', 'DELETE')}>
              Remove
            </Button>
          )}
        </div>
      ))}
      {open && (
        <Approve
          r={open}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            reload();
            onApproved?.();
          }}
        />
      )}
    </Card>
  );
}

function Approve({ r, onClose, onDone }) {
  const landlord = r.role === 'landlord';
  const { data: options } = useApi(landlord ? '/options/landlords' : '/options/tenancies');
  const [first, ...rest] = (r.name || '').split(/\s+/);
  const [v, setV] = useState({ mode: '', name: r.name, forename: first, surname: rest.join(' '), phone: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const field = (name, label, extra) => (
    <FormField
      f={{ name, label, required: true, ...extra }}
      value={v[name]}
      set={x => setV(o => ({ ...o, [name]: x, ...(name === 'tenancyId' && { tenantId: '' }) }))}
    />
  );
  const pick = list => ({ type: 'select', options: (list || []).map(o => [o.id, o.label]) });
  const submit = async e => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    const { mode, landlordId, tenantId, ...body } = v;
    try {
      await api(`/access-requests/${r.id}/approve`, {
        method: 'POST',
        body: mode === 'existing' ? { ...body, landlordId, tenantId } : body,
      });
      onDone();
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  return (
    <Modal title={`Approve ${r.name || r.email}`} onClose={onClose}>
      <p>
        Only approve someone you recognise. <b>{r.email}</b> will be able to sign in and see that{' '}
        {landlord ? "landlord's properties" : 'tenancy'}.
      </p>
      <form className="form" onSubmit={submit}>
        {!landlord && field('tenancyId', 'Tenancy', pick(options))}
        {field('mode', 'Who is this?', {
          type: 'select',
          options: landlord
            ? [
                ['existing', 'A landlord already in the list'],
                ['new', 'A new landlord'],
              ]
            : [
                ['existing', 'A tenant already on this tenancy'],
                ['new', 'A new tenant to add'],
              ],
        })}
        {v.mode === 'existing' &&
          (landlord
            ? field('landlordId', 'Landlord', pick(options))
            : field('tenantId', 'Tenant', pick(options?.find(o => o.id === +v.tenancyId)?.tenants)))}
        {v.mode === 'existing' && (
          <p className="muted">Their sign-in email changes to {r.email}. The old email stops working.</p>
        )}
        {v.mode === 'new' &&
          (landlord ? (
            field('name', 'Full name')
          ) : (
            <>
              {field('forename', 'First name')}
              {field('surname', 'Last name')}
            </>
          ))}
        {v.mode === 'new' && field('phone', 'Phone (optional)', { required: false })}
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Approve'}
        </Button>
      </form>
    </Modal>
  );
}
