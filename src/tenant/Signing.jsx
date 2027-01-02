import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FaCheckCircle } from 'react-icons/fa';
import { Button, Card, Page } from '../components/ui';
import { useSave } from '../components/useSave';
import { fmtDate, fullAddr } from '../lib/api';
import { loading, useTenant, write } from './common';

// The agreement: read it, then sign by typing your name
// The Tenancy Guide was changed after the application
export function SignGuide() {
  const { data: me, error, reload } = useTenant(),
    [name, setName] = useState(''),
    { save, busy, error: saveError } = useSave();
  if (!me) return loading(error);
  const t = me.tenant,
    full = t.contactDetails.fullname,
    doc = me.documents.findLast(d => d.type === 'guide'),
    plain = s => (s || '').trim().replace(/\s+/g, ' ').toLowerCase(),
    home = <Link to={`/tenant/${t.id}/tenancy-home/overview`}>Go to my homepage</Link>;
  return (
    <Page title="The new Tenancy Guide" sub={fullAddr(me.tenancy?.address)}>
      <Card className="narrow">
        {doc && (
          <p>
            <a className="btn outline" href={doc.url} target="_blank" rel="noreferrer">
              Open {doc.name}
            </a>
          </p>
        )}
        {!me.guideToSign ? (
          <p>There is no new guide to sign. {home}</p>
        ) : (
          <form
            className="form"
            onSubmit={e => {
              e.preventDefault();
              save(async () => {
                await write('guide', t.id, 'POST', { name, fileId: me.guideToSign });
                reload();
              });
            }}
          >
            <p>By typing your full name below you confirm that you have read the guide.</p>
            <label>
              Type your full name ({full})
              <input className="input" required value={name} onChange={e => setName(e.target.value)} />
            </label>
            {saveError}
            <Button type="submit" disabled={busy || plain(name) !== plain(full)}>
              Sign guide
            </Button>
          </form>
        )}
      </Card>
    </Page>
  );
}

export function SignAgreement() {
  const { data: me, error, reload } = useTenant();
  const [name, setName] = useState('');
  const { save, busy, error: saveError } = useSave();
  if (!me) return loading(error);
  const t = me.tenant,
    full = t.contactDetails.fullname,
    doc = me.documents.findLast(d => d.type === 'agreement'),
    plain = s => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return (
    <Page title="Sign your tenancy agreement" sub={fullAddr(me.tenancy?.address)}>
      <Card className="narrow">
        {doc && (
          <p>
            <a className="btn outline" href={doc.url} target="_blank" rel="noreferrer">
              Open {doc.name}
            </a>
          </p>
        )}
        {t.allSigned ? (
          <p>
            <FaCheckCircle color="#5cb85c" /> You have signed this agreement{t.signedAt && ` on ${fmtDate(t.signedAt)}`}
            . <Link to={`/tenant/${t.id}/tenancy-home/overview`}>Go to my homepage</Link>
          </p>
        ) : !me.canSign ? (
          <p>
            This agreement is not ready for your signature yet.{' '}
            <Link to={`/tenant/${t.id}/tenancy-home/overview`}>Go to my homepage</Link>
          </p>
        ) : (
          <form
            className="form"
            onSubmit={e => {
              e.preventDefault();
              save(async () => {
                await write('sign', t.id, 'POST', { name, fileId: doc.id });
                reload();
              });
            }}
          >
            <p>
              By typing your full name below you confirm that you have read the tenancy agreement and agree to its
              terms.
            </p>
            <label>
              Type your full name ({full})
              <input className="input" required value={name} onChange={e => setName(e.target.value)} />
            </label>
            {saveError}
            <Button type="submit" disabled={busy || plain(name) !== plain(full)}>
              Sign agreement
            </Button>
          </form>
        )}
      </Card>
    </Page>
  );
}
