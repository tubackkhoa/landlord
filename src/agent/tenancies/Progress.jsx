import { FaCheckCircle, FaExclamationCircle } from 'react-icons/fa';
import { useState } from 'react';
import { Button, Card } from '../../components/ui';
import { sentTo, useAct } from '../../components/useAct';
import { api, fmtDate, money, titleCase } from '../../lib/api';

const sentence = s => {
  const x = titleCase(s).toLowerCase();
  return x[0].toUpperCase() + x.slice(1);
};
const STEPS = [
  ['tenantSignUp', 'Tenant sign-up'],
  ['landlordOffer', 'Landlord offer'],
  ['referencing', 'Referencing'],
  ['finalSigning', 'Final signing'],
  ['execute', 'Execute'],
];

export function Progress({ p, onExecute }) {
  const [err, setErr] = useState('');
  if (!p) return null;
  const steps = STEPS.filter(([k]) => p[k]?.isApplicable !== false);
  const current = steps.find(([k]) => k !== 'landlordOffer' && p[k]?.status !== 'complete');
  return (
    <Card>
      <div className="progress" style={{ gridTemplateColumns: `repeat(${steps.length}, 1fr)` }}>
        {steps.map(([k, label]) => {
          const done = p[k]?.status === 'complete';
          const cur = current?.[0] === k || p[k]?.status === 'in-progress';
          return (
            <div key={k}>
              <div className={'bar' + (done ? ' done' : cur ? ' current' : '')} />
              <div style={{ fontWeight: cur ? 700 : 400 }}>{label}</div>
              <div className="muted">
                {done ? (
                  <>
                    <FaCheckCircle color="#5cb85c" /> Completed
                  </>
                ) : cur ? (
                  <>
                    <FaExclamationCircle color="#f0a43a" /> {sentence(p[k]?.statusReason || 'In progress')}
                  </>
                ) : (
                  'Not started'
                )}
              </div>
            </div>
          );
        })}
      </div>
      {current?.[0] === 'execute' && (
        <div className="alert">
          <div>
            <b>
              <FaExclamationCircle color="#f0a43a" /> Execute
            </b>
            <div>All parties have signed, time to execute the contract.</div>
            {err && <div className="error">{err}</div>}
          </div>
          <Button onClick={() => onExecute().catch(e => setErr(e.message))}>Execute tenancy</Button>
        </div>
      )}
    </Card>
  );
}

export function EmailState({ log, tenant, landlord }) {
  const last = (log || []).findLast(e => (tenant ? e.tenantId === tenant.id : e.landlordId === landlord.id));
  if (!last) return null;
  const when = new Date(last.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
  return last.status === 'sent' ? (
    <div className="sub">
      {last.about || 'Email'}: sent to {last.to} on {when}
      {last.documents?.length > 0 && `, with ${last.documents.join(', ')}`}
    </div>
  ) : (
    <div className="error">
      Email to {last.to} failed on {when}: {last.error}
    </div>
  );
}

export function NextStep({ t, act, onContact, onAgreement, onSigning }) {
  const [sending, setSending] = useState(false),
    p = t.moveInPayment,
    waiting = Object.values(t.portal || {}).filter(x => x.next).length;
  const remind = async () => {
    setSending(true);
    await act(() => api(`/tenancies/${t.id}/emails`, { method: 'POST', body: { type: 'next' } }));
    setSending(false);
  };
  const Remind = ({ label }) => (
    <Button variant="outline" disabled={sending} onClick={remind}>
      {sending ? 'Sending…' : label}
    </Button>
  );
  const { stage } = t.tenancy,
    agreement = (t.detail?.files || []).some(f => f.type === 'agreement');
  const box = (title, text, button) => (
    <Card>
      <div className="alert" style={{ marginTop: 0 }}>
        <div>
          <b>{title}</b>
          <div>{text}</div>
        </div>
        {button}
      </div>
    </Card>
  );
  if ([1, 2].includes(stage) && !t.detail?.emails?.some(e => e.status === 'sent'))
    return box(
      'Check the details, then contact the tenants',
      'The tenants have not been emailed yet. Make sure everything is correct first.',
      <Button onClick={onContact}>Contact tenants</Button>,
    );
  if (stage === 2)
    return box(
      'Waiting for the tenants',
      'They have to complete their application.',
      waiting > 0 && <Remind label="Send a reminder" />,
    );
  if (stage === 5 && agreement)
    return box(
      'Waiting for signatures',
      'The agreement is ready. Email the landlords and tenants who still have to sign it.',
      waiting + t.landlordsToSign.length > 0 && <Remind label="Email them to sign" />,
    );
  if (
    [6, 7].includes(stage) &&
    (t.detail?.tenants || []).some(x => x.signedAt) &&
    t.detail?.main?.addedBy &&
    !p.receivedAt &&
    p.total > 0
  )
    return box(
      `Move-in payment: ${money(p.total, false)}`,
      `First rent payment ${money(p.rent, false)}${p.dueOn ? ` (due ${fmtDate(p.dueOn)})` : ''} and deposit ${money(p.deposit, false)}${p.holding ? `, less the holding deposit of ${money(p.holding, false)}` : ''}. The tenants see how to pay in their account.`,
      <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {waiting > 0 && <Remind label="Email tenants to pay" />}
        <Button
          onClick={() =>
            confirm('Have you received the full amount?') &&
            act(() => api(`/tenancies/${t.id}/move-in-payment`, { method: 'PUT', body: { received: true } }))
          }
        >
          Mark as received
        </Button>
      </span>,
    );
  if (stage === 5 && !agreement)
    return box(
      'Add the tenancy agreement',
      'Write it from your template or upload your own, under “Tenancy agreement” below. The landlord and tenants can then read and sign it.',
      <Button onClick={onAgreement}>Upload agreement</Button>,
    );
  if ([3, 4].includes(stage))
    return box(
      'Referencing',
      'Check the reference forms below. When you are happy with them, move on to final signing.',
      <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {waiting > 0 && <Remind label="Send a reminder" />}
        <Button onClick={onSigning}>Go to final signing</Button>
      </span>,
    );
  return null;
}

// The offer notice can go to the landlord while the tenants are still busy
export function OfferStep({ t, reload }) {
  const { act, busy, message } = useAct(reload),
    waits = t.detail?.progress?.landlordOffer?.statusReason === 'readyToSend';
  if (!waits || ![2, 3, 4].includes(t.tenancy.stage) || !t.detail?.emails?.some(e => e.status === 'sent')) return null;
  return (
    <Card>
      <div className="alert" style={{ marginTop: 0 }}>
        <div>
          <b>Landlord offer</b>
          <div>When you're ready, the offer notice can be sent to the landlord.</div>
          {message}
        </div>
        <Button
          disabled={busy}
          onClick={() =>
            confirm('Email the offer notice to the landlord?') &&
            act(
              () => api(`/tenancies/${t.id}/offer`, { method: 'POST' }).then(sentTo),
              x => x,
            )
          }
        >
          {busy ? 'Sending…' : 'Send offer notice'}
        </Button>
      </div>
    </Card>
  );
}
