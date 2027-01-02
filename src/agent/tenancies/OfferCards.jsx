import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card, Modal } from '../../components/ui';
import { sentTo, useAct } from '../../components/useAct';
import { api, base, fmtDate } from '../../lib/api';
import { Open, Row } from './parts';

const OFFER = { accepted: ['green', 'Accepted'], refused: ['red', 'Refused'] };

export function OfferCard({ t, reload }) {
  const { act, busy, message } = useAct(reload),
    o = t.detail?.offer,
    over = [6, 7].includes(t.tenancy.stage);
  if (!t.detail?.main?.addedBy) return null;
  return (
    <Card title="Offer notice" extra={o?.answer && <Badge tone={OFFER[o.answer][0]}>{OFFER[o.answer][1]}</Badge>}>
      <p>
        {!o?.sentAt
          ? "The offer notice hasn't been sent yet. The landlord can accept or refuse it in their account."
          : o.answer
            ? `${o.answeredBy} ${o.answer} the offer on ${fmtDate(o.answeredAt)}.`
            : `Sent on ${fmtDate(o.sentAt)} by ${o.sentBy}. Waiting for the landlord's answer.`}
      </p>
      {o?.note && <p className="muted">They wrote: {o.note}</p>}
      {message}
      <Row>
        {o?.fileId && <Open href={`/api/files/${o.fileId}`}>View offer notice</Open>}
        {!over && <Open href={`/api/tenancies/${t.id}/letters/offer`}>View draft</Open>}
        {!over && (
          <Button
            disabled={busy}
            onClick={() =>
              confirm(
                o?.answer
                  ? 'Send a new offer notice? The landlord has to answer again.'
                  : 'Email the offer notice to the landlord?',
              ) &&
              act(
                () => api(`/tenancies/${t.id}/offer`, { method: 'POST' }).then(sentTo),
                x => x,
              )
            }
          >
            {busy ? 'Sending…' : o?.sentAt ? 'Send again with the current details' : 'Send offer notice'}
          </Button>
        )}
      </Row>
    </Card>
  );
}

export function ReportCard({ t, reload }) {
  const { act, busy, message } = useAct(reload),
    [open, setOpen] = useState(false),
    r = t.detail?.report;
  if (!Object.values(t.portal || {}).some(p => p.references?.submittedAt)) return null;
  const send = signOff =>
    act(
      () => api(`/tenancies/${t.id}/reference-report`, { method: 'POST', body: { signOff } }).then(sentTo),
      x => x,
    ).then(good => good && setOpen(false));
  return (
    <Card title="Reference report for the landlord" extra={r?.approvedAt && <Badge tone="green">Approved</Badge>}>
      <p>
        {r?.approvedAt
          ? `${r.approvedBy} approved it on ${fmtDate(r.approvedAt)}.`
          : r?.sentAt
            ? `Sent on ${fmtDate(r.sentAt)}.${r.signOff ? ' Waiting for approval.' : ''}`
            : 'The outcome of each check, without ID or bank papers.'}
      </p>
      {message}
      <Row>
        <Open href={`/api/tenancies/${t.id}/reference-report`}>View report</Open>
        <Button onClick={() => setOpen(true)}>Send report to landlord</Button>
      </Row>
      {open && (
        <Modal title="Send the reference report" onClose={() => setOpen(false)}>
          <p>What does the landlord have to do?</p>
          {message}
          <Row>
            <Button disabled={busy} onClick={() => send(false)}>
              Only read it
            </Button>
            <Button disabled={busy} variant="outline" onClick={() => send(true)}>
              Read and approve it
            </Button>
          </Row>
        </Modal>
      )}
    </Card>
  );
}

export function CancelCard({ t }) {
  const nav = useNavigate(),
    [open, setOpen] = useState(false),
    [email, setEmail] = useState(true),
    { act, busy, message } = useAct();
  if (t.tenancy.stage === 6) return null;
  return (
    <Card title="Cancel the tenancy offer">
      <p className="muted">For when the tenancy does not go ahead.</p>
      <Button variant="ghost" onClick={() => setOpen(true)}>
        Cancel tenancy offer
      </Button>
      {open && (
        <Modal title="Cancel offer" onClose={() => setOpen(false)}>
          <p>The tenancy is removed, with its documents, references and signatures. This cannot be undone.</p>
          <label className="check">
            <input type="checkbox" checked={email} onChange={e => setEmail(e.target.checked)} /> Email the tenants that
            it does not go ahead
          </label>
          {message}
          <Row>
            <Button
              disabled={busy}
              onClick={() =>
                act(() => api(`/tenancies/${t.id}/cancel`, { method: 'POST', body: { email } })).then(
                  good => good && nav(`${base}/tenancies/open`),
                )
              }
            >
              {busy ? 'Cancelling…' : 'Cancel offer'}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Keep it
            </Button>
          </Row>
        </Modal>
      )}
    </Card>
  );
}
