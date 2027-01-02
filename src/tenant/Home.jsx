import { useState } from 'react';
import { FaExclamationCircle } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Modal, Page } from '../components/ui';
import { useSave } from '../components/useSave';
import { fmtDate } from '../lib/api';
import { loading, useTenant, write } from './common';

// "We're missing some important information" — shown until a phone number is saved
export function MissingInfo({ me, reload }) {
  const [phone, setPhone] = useState('');
  const [closed, setClosed] = useState(false);
  const { save, busy, error } = useSave();
  if (closed || me.tenant.contactDetails.phone) return null;
  return (
    <Modal title="We’re missing some important information" onClose={() => setClosed(true)}>
      <div className="alert" style={{ marginTop: 0 }}>
        <span>
          <FaExclamationCircle color="#f0a43a" /> Provide the required information to continue with your tenancy
          application.
        </span>
      </div>
      <label className="form" style={{ fontWeight: 600 }}>
        Phone number
        <input className="input" value={phone} onChange={e => setPhone(e.target.value)} />
      </label>
      <p className="muted">
        We will never use your information for marketing purposes unless you have previously given us permission to do
        so.
      </p>
      {error}
      <div style={{ textAlign: 'right' }}>
        <Button
          disabled={!phone || busy}
          onClick={() =>
            save(async () => {
              await write('phone', me.tenant.id, 'PUT', { phone });
              reload();
            })
          }
        >
          Save
        </Button>
      </div>
    </Modal>
  );
}

export function TenantHome() {
  const { data: me, reload, error } = useTenant();
  if (!me) return loading(error);
  return (
    <Page>
      <Card title="My tenancy applications" className="narrow">
        {me.tenancies.map(x => (
          <div key={x.id}>
            <h3>
              <Badge tone="green">•••</Badge> {+x.stage === 6 ? 'Complete' : 'In progress'}
            </h3>
            <div className="card" style={{ border: '2px solid var(--teal)' }}>
              <p className="muted">
                Start date: {fmtDate(x.start_date)}
                {x.end_date && ` · End date: ${fmtDate(x.end_date)}`}
              </p>
              <p style={{ fontSize: 18 }}>
                {[x.address1, x.address2, x.address3, x.postcode].filter(Boolean).map((l, i) => (
                  <span key={i}>
                    {l}
                    <br />
                  </span>
                ))}
              </p>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Documents and details on your tenancy.</span>
                <Link to={`/tenant/${x.tenant_id}/tenancy-home/overview`}>View this tenancy</Link>
              </div>
            </div>
          </div>
        ))}
      </Card>
      <MissingInfo me={me} reload={reload} />
    </Page>
  );
}
