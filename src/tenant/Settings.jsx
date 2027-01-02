import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '../auth/session';
import { PasswordRow } from '../components/PasswordRow';
import { Badge, Button, Card, Modal, Page } from '../components/ui';
import { useSave } from '../components/useSave';
import { fmtDate } from '../lib/api';
import { loading, useTenant, write } from './common';

export function TenantSettings() {
  const { data: me, reload, error } = useTenant();
  const { logout } = useSession();
  const nav = useNavigate();
  const [mk, setMk] = useState(false);
  const [ph, setPh] = useState(null);
  const { save, busy, error: saveError } = useSave();
  if (!me) return loading(error);
  return (
    <Page title="My Account">
      <Card>
        <div className="reminder">
          <span>
            <b style={{ width: 'auto' }}>Contact details</b>
            <div className="muted">
              {me.tenant.contactDetails.fullname} · {me.tenant.email} ·{' '}
              {me.tenant.contactDetails.phone || 'No phone number'}
            </div>
          </span>
          <Button variant="outline" onClick={() => setPh(me.tenant.contactDetails.phone || '')}>
            Change phone
          </Button>
        </div>
        <PasswordRow />
        <div className="reminder">
          <span>
            <b>Marketing preferences</b>
            <div className="muted">Set and update your marketing preferences</div>
          </span>
          <Button variant="outline" onClick={() => setMk(true)}>
            Update
          </Button>
        </div>
        <div className="reminder">
          <span>
            <b>Logout</b>
            <div className="muted">Sign out of your account</div>
          </span>
          <Button
            variant="outline"
            onClick={async () => {
              await logout();
              nav('/sign-in');
            }}
          >
            Logout
          </Button>
        </div>
        <div className="reminder">
          <span>
            <b>Delete account</b>
            <div className="muted">Submit a request to permanently delete your account and all associated data.</div>
          </span>
          {me.state.deleteRequestedAt ? (
            <>
              <Badge tone="amber">Requested {fmtDate(me.state.deleteRequestedAt)}</Badge>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  save(async () => {
                    await write('delete-request', me.tenant.id, 'DELETE');
                    reload();
                  })
                }
              >
                Cancel request
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                confirm('Request account deletion?') &&
                save(async () => {
                  await write('delete-request', me.tenant.id, 'POST');
                  reload();
                })
              }
            >
              Request account deletion
            </Button>
          )}
        </div>
        {!mk && ph == null && saveError}
      </Card>
      {ph != null && (
        <Modal title="Phone number" onClose={() => setPh(null)}>
          <form
            className="form"
            onSubmit={e => {
              e.preventDefault();
              save(async () => {
                await write('phone', me.tenant.id, 'PUT', { phone: ph });
                setPh(null);
                reload();
              });
            }}
          >
            <label>
              Phone number
              <input className="input" type="tel" required value={ph} onChange={e => setPh(e.target.value)} />
            </label>
            <p className="muted">You sign in with your email address, so only your agent can change it.</p>
            {saveError}
            <Button type="submit" disabled={busy}>
              Save
            </Button>
          </form>
        </Modal>
      )}
      {mk && (
        <Modal title="Marketing preferences" onClose={() => setMk(false)}>
          <MarketingForm
            initial={me.marketing}
            onSave={v =>
              save(async () => {
                await write('marketing', me.tenant.id, 'PUT', v);
                setMk(false);
                reload();
              })
            }
          />
          {saveError}
        </Modal>
      )}
    </Page>
  );
}

function MarketingForm({ initial, onSave }) {
  const [v, setV] = useState(initial || {});
  return (
    <div className="form">
      {['email', 'sms', 'phone'].map(k => (
        <label key={k} className="check">
          <input type="checkbox" checked={!!v[k]} onChange={e => setV({ ...v, [k]: e.target.checked })} />{' '}
          {k.toUpperCase()}
        </label>
      ))}
      <Button onClick={() => onSave(v)}>Save</Button>
    </div>
  );
}
