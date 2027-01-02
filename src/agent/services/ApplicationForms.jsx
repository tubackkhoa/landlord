// Applications: the public form's link and email, the applicant's answers, and turning an application into a tenancy.
import { useEffect, useState } from 'react';
import { Badge, Button, Field, Modal } from '../../components/ui';
import { api, fmtDate, money, useApi } from '../../lib/api';

export function SendForm({ a, onClose }) {
  const { data: mail } = useApi('/gmail/status');
  const [link, setLink] = useState(''),
    [err, setErr] = useState(''),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api(`/applications/${a.id}/send`, { method: 'POST', body: {} }).then(
      x => setLink(x.link),
      x => setErr(x.message),
    );
  }, [a.id]);
  const email = async () => {
    setErr('');
    setBusy(true);
    try {
      setMsg(`Sent to ${(await api(`/applications/${a.id}/send`, { method: 'POST', body: { email: true } })).sentTo}.`);
    } catch (x) {
      setErr(x.message);
    }
    setBusy(false);
  };
  const copy = () =>
    navigator.clipboard.writeText(link).then(
      () => setMsg('Link copied.'),
      () => setErr('Select the link and copy it yourself.'),
    );
  return (
    <Modal title={`Application form for ${a.applicantName}`} onClose={onClose}>
      <p>Anyone with this link can fill in the form once, without signing in.</p>
      <div className="form">
        <label>
          <span>Link</span>
          <input className="input" readOnly value={link} onFocus={e => e.target.select()} />
        </label>
      </div>
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      {msg && <p role="status">{msg}</p>}
      <p style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <Button disabled={!link} variant="outline" onClick={copy}>
          Copy link
        </Button>
        <Button disabled={!link || busy || !mail?.ready} onClick={email}>
          {busy ? 'Sending…' : `Email it to ${a.applicantEmail}`}
        </Button>
      </p>
      {mail && !mail.ready && (
        <p className="muted">To send it by email, connect Gmail first, under Manage branch → Integrations.</p>
      )}
    </Modal>
  );
}

function Answers({ a, onClose, onTenancy }) {
  const x = a.answers;
  return (
    <Modal wide title={`Application of ${a.applicantName}`} onClose={onClose}>
      <Field label="Email">{a.applicantEmail}</Field>
      <Field label="Phone">{a.applicantPhoneNumber}</Field>
      {x ? (
        <>
          <Field label="Current address">{x.currentAddress}</Field>
          <Field label="Wants to move in">{fmtDate(x.moveInDate)}</Field>
          <Field label="People moving in">{String(x.people)}</Field>
          <Field label="Work">{x.employment}</Field>
          <Field label="Yearly income">{money(x.yearlyIncome, false)}</Field>
          <Field label="Pets">{x.pets ? 'Yes' : 'No'}</Field>
          <Field label="Notes">{x.notes}</Field>
          <Field label="Sent">{fmtDate(a.completedAt)}</Field>
        </>
      ) : (
        <p className="muted">
          The answers are not stored here: this application was imported, or an agent marked it as completed.
        </p>
      )}
      <p>
        <Button onClick={onTenancy}>Create a tenancy</Button>
      </p>
    </Modal>
  );
}

// const forms = useApplicationForms(crud): render forms.ui once, add forms.col to the table, call forms.send(row) for the link
export function useApplicationForms(crud) {
  const [open, setOpen] = useState(null),
    close = () => setOpen(null); // { a, send }
  const tenancy = a => {
    const p = (a.applicantName || '').trim().split(/\s+/);
    close();
    crud.add('tenancies', {
      propertyId: a.propertyId,
      ...(a.answers?.moveInDate && { startDate: a.answers.moveInDate }),
      tenants: [
        {
          key: 1,
          forename: p[0],
          surname: p.slice(1).join(' '),
          email: a.applicantEmail,
          phone: a.applicantPhoneNumber,
        },
      ],
    });
  };
  return {
    send: a => setOpen({ a, send: true }),
    col: {
      key: 'form',
      title: 'Form',
      render: a => (
        <span onClick={e => e.stopPropagation()}>
          {a.applicationIsComplete ? (
            <button className="btn ghost sm" onClick={() => setOpen({ a })}>
              View answers
            </button>
          ) : a.status === 'archived' ? (
            '-'
          ) : (
            <button className="btn ghost sm" onClick={() => setOpen({ a, send: true })}>
              Send form
            </button>
          )}
        </span>
      ),
    },
    ui:
      open &&
      (open.send ? (
        <SendForm a={open.a} onClose={close} />
      ) : (
        <Answers a={open.a} onClose={close} onTenancy={() => tenancy(open.a)} />
      )),
  };
}

export const applicationStatus = r => (
  <>
    {r.applicationIsComplete ? <Badge tone="green">Completed</Badge> : <Badge tone="amber">Waiting for answers</Badge>}{' '}
    {r.status === 'archived' && <Badge>Archived</Badge>}
  </>
);
