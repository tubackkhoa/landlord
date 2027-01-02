import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useSession } from '../auth/session';
import { TermsView } from '../components/TermsForm';
import { Badge, Button, Card, NotFound, Page } from '../components/ui';
import { useSave } from '../components/useSave';
import { api, fmtDate, fullAddr, money, titleCase, useApi } from '../lib/api';
import { MGMT, TTYPE } from './common';

const plain = s => s.trim().replace(/\s+/g, ' ').toLowerCase();

// Action centre → "Review and sign" (rental contract)
// The offer notice that the agent sent: accept or refuse it
export function OfferNotice() {
  const { id } = useParams(),
    { data: o, error, reload } = useApi(`/landlord/offer/${id}`),
    [note, setNote] = useState(''),
    { save, busy, error: saveError } = useSave();
  if (error) return <NotFound />;
  if (!o) return null;
  const answer = a =>
    (a === 'accepted' || confirm('Refuse this offer?')) &&
    save(async () => {
      await api(`/landlord/offer/${id}`, { method: 'POST', body: { answer: a, note, version: o.version } });
      reload();
    });
  return (
    <Page
      crumb={
        <>
          <Link to="/landlord-hub/home">Home</Link> / Offer
        </>
      }
      title="An offer for your property"
      sub={o.address}
    >
      <Card className="narrow">
        <p>
          Sent on {fmtDate(o.sentAt)}.{' '}
          <a href={`/api/landlord/offer/${id}/file`} target="_blank" rel="noreferrer">
            Open the offer notice
          </a>
        </p>
        {o.answer ? (
          <p>
            <Badge tone={o.answer === 'accepted' ? 'green' : 'red'}>{titleCase(o.answer)}</Badge> by {o.answeredBy} on{' '}
            {fmtDate(o.answeredAt)}. <Link to="/landlord-hub/home">Back to home</Link>
          </p>
        ) : (
          <div className="form">
            <label>
              <span>A message for your agent (optional)</span>
              <textarea className="input" rows={3} value={note} onChange={e => setNote(e.target.value)} />
            </label>
            {saveError}
            <div className="actions">
              <Button disabled={busy} onClick={() => answer('accepted')}>
                Accept the offer
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => answer('refused')}>
                Refuse
              </Button>
            </div>
          </div>
        )}
      </Card>
    </Page>
  );
}

export function ReferenceReport() {
  const { id } = useParams(),
    { data: r, error, reload } = useApi(`/landlord/report/${id}`),
    { save, busy, error: saveError } = useSave();
  if (error) return <NotFound />;
  if (!r) return null;
  return (
    <Page
      crumb={
        <>
          <Link to="/landlord-hub/home">Home</Link> / Reference report
        </>
      }
      title="Reference report"
      sub={r.address}
    >
      <Card className="narrow">
        <p>
          Sent on {fmtDate(r.sentAt)}.{' '}
          <a href={`/api/landlord/report/${id}/file`} target="_blank" rel="noreferrer">
            Open the report
          </a>
        </p>
        {r.approvedAt ? (
          <p>
            <Badge tone="green">Approved</Badge> by {r.approvedBy} on {fmtDate(r.approvedAt)}.{' '}
            <Link to="/landlord-hub/home">Back to home</Link>
          </p>
        ) : r.signOff ? (
          <>
            {saveError}
            <Button
              disabled={busy}
              onClick={() =>
                save(async () => {
                  await api(`/landlord/report/${id}`, { method: 'POST', body: { version: r.version } });
                  reload();
                })
              }
            >
              Approve these tenants
            </Button>
            <p className="muted">Do you have doubts? Contact your agent instead.</p>
          </>
        ) : (
          <p>
            You don't have to do anything. <Link to="/landlord-hub/home">Back to home</Link>
          </p>
        )}
      </Card>
    </Page>
  );
}

export function SignContract() {
  const { id } = useParams();
  const { session } = useSession();
  const { data, error, reload } = useApi(`/landlord/tenancy/${id}`);
  const [name, setName] = useState('');
  const { save, busy, error: saveError } = useSave();
  if (error) return <NotFound />;
  if (!data) return null;
  const t = data.tenancy,
    me = session.user.name;
  return (
    <Page
      crumb={
        <>
          <Link to="/landlord-hub/home">Home</Link> / Sign Rental Contract
        </>
      }
      title="Sign Rental Contract"
      sub={fullAddr(data.property.address)}
    >
      <Card title="Tenancy summary">
        <div className="ll-details">
          <div>
            <h4>Proposed start</h4>
            {fmtDate(t.startDate)}
          </div>
          <div>
            <h4>Rent</h4>
            {money(t.monthlyRent)} /month
          </div>
          <div>
            <h4>Type</h4>
            {TTYPE[t.type] || t.type} | {MGMT[t.managementLevel]}
          </div>
          <div>
            <h4>Tenants</h4>
            {t.tenants.map(x => x.name).join(', ')}
          </div>
          <div>
            <h4>Deposit</h4>
            {t.deposit ? [money(t.deposit.amount), t.deposit.provider].filter(Boolean).join(' · ') : 'None'}
          </div>
          <div>
            <h4>Documents</h4>
            {t.documents.length
              ? t.documents.map(doc => (
                  <div key={doc.type}>
                    {doc.url ? (
                      <a href={doc.url} target="_blank" rel="noreferrer">
                        Open the {titleCase(doc.type).toLowerCase()}
                      </a>
                    ) : (
                      titleCase(doc.type)
                    )}
                  </div>
                ))
              : 'None yet'}
          </div>
        </div>
      </Card>
      <Card title="Signature">
        {data.signedAt ? (
          <p>
            <Badge tone="green">Signed</Badge> You signed this contract on {fmtDate(data.signedAt)}.{' '}
            <Link to="/landlord-hub/home">Back to home</Link>
          </p>
        ) : !data.canSign ? (
          <p>
            {data.waitingForAgreement
              ? "Your agent hasn't added the tenancy agreement yet. You can sign it once it is here."
              : "This contract doesn't need your signature."}{' '}
            <Link to="/landlord-hub/home">Back to home</Link>
          </p>
        ) : (
          <form
            className="form"
            onSubmit={e => {
              e.preventDefault();
              save(async () => {
                await api(`/landlord/tenancy/${id}/sign`, {
                  method: 'POST',
                  body: { name, fileId: t.documents.find(x => x.type === 'tenancyAgreement')?.fileId },
                });
                reload();
              });
            }}
          >
            <p>
              By typing your full name below you confirm you have reviewed the tenancy agreement and agree to its terms.
            </p>
            <label>
              <span>Type your full name ({me})</span>
              <input className="input" required value={name} onChange={e => setName(e.target.value)} />
            </label>
            {saveError}
            <Button type="submit" disabled={busy || plain(name) !== plain(me)}>
              Sign contract
            </Button>
          </form>
        )}
      </Card>
    </Page>
  );
}

export function SignTerms() {
  const { id } = useParams(),
    { session } = useSession(),
    { data: x, error, reload } = useApi(`/landlord/terms/${id}`),
    [name, setName] = useState('');
  const { save, busy, error: saveError } = useSave(),
    me = session.user.name;
  if (error) return <NotFound />;
  if (!x) return null;
  return (
    <Page
      crumb={
        <>
          <Link to="/landlord-hub/home">Home</Link> / Terms of Business
        </>
      }
      title="Terms of Business"
      sub={x.address}
    >
      <Card title={`With ${x.company.name}`}>
        <TermsView x={x} />
      </Card>
      <Card title="Signature">
        {x.status === 'signed' ? (
          <p>
            <Badge tone="green">Signed</Badge> By {x.signedBy} on {fmtDate(x.signedAt)}.{' '}
            <Link to="/landlord-hub/home">Back to home</Link>
          </p>
        ) : (
          <form
            className="form"
            onSubmit={e => {
              e.preventDefault();
              save(async () => {
                await api(`/landlord/terms/${id}/sign`, { method: 'POST', body: { name, version: x.version } });
                reload();
              });
            }}
          >
            <p>By typing your full name below you confirm that you have read these terms and agree to them.</p>
            <label>
              <span>Type your full name ({me})</span>
              <input className="input" required value={name} onChange={e => setName(e.target.value)} />
            </label>
            {saveError}
            <Button type="submit" disabled={busy || plain(name) !== plain(me)}>
              Sign terms
            </Button>
          </form>
        )}
      </Card>
    </Page>
  );
}
