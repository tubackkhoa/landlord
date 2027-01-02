import { useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useSession } from '../auth/session';
import { PasswordRow } from '../components/PasswordRow';
import { Badge, Button, Card, Page } from '../components/ui';
import { useSave } from '../components/useSave';
import { api, useApi } from '../lib/api';

export function LandlordSettings() {
  const { logout, refresh } = useSession();
  const { data, reload } = useApi('/landlord/contact');
  const nav = useNavigate();
  return (
    <Page title="My Account">
      {data?.map(l => (
        <ContactForm
          key={l.id}
          landlord={l}
          many={data.length > 1}
          onSaved={() => {
            reload();
            refresh();
          }}
        />
      ))}
      <Card>
        <PasswordRow />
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
      </Card>
    </Page>
  );
}

const FIELDS = [
  ['address1', 'Address line 1', true],
  ['address2', 'Address line 2'],
  ['city', 'City'],
  ['postcode', 'Postcode', true],
];

function ContactForm({ landlord: l, many, onSaved }) {
  const [v, setV] = useState(l),
    [done, setDone] = useState(false);
  const { save, busy, error } = useSave();
  useEffect(() => setV(l), [l]);
  const set = patch => {
    setDone(false);
    setV({ ...v, ...patch });
  };
  return (
    <Card title={many ? `Contact details: ${l.name}` : 'Contact details'}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (
            await save(() =>
              api(`/landlord/contact/${l.id}`, {
                method: 'PUT',
                body: { name: v.name, phone: v.phone, address: v.address },
              }),
            )
          ) {
            setDone(true);
            onSaved();
          }
        }}
      >
        <div className="form-grid">
          <label>
            Full name
            <input className="input" required value={v.name} onChange={e => set({ name: e.target.value })} />
          </label>
          <label>
            Phone
            <input className="input" type="tel" value={v.phone} onChange={e => set({ phone: e.target.value })} />
          </label>
          <label>
            Email
            <input className="input" value={v.email} disabled />
            <small className="muted">This is how you sign in. Ask your agent to change it.</small>
          </label>
          {FIELDS.map(([k, label, required]) => (
            <label key={k}>
              {label}
              <input
                className="input"
                required={required}
                value={v.address[k]}
                onChange={e => set({ address: { ...v.address, [k]: e.target.value } })}
              />
            </label>
          ))}
        </div>
        {error}
        <p>
          <Button type="submit" disabled={busy}>
            Save changes
          </Button>{' '}
          {done && <Badge tone="green">Saved</Badge>}
        </p>
      </form>
    </Card>
  );
}
