// The public application form (link sent by an agent). No sign-in; see server/tenancies/apply.js.
import { useParams } from 'react-router-dom';
import { useState } from 'react';
import { SiteFooter } from '../components/SiteInfo';
import { AuthTop, Button, Card, FormField } from '../components/ui';
import { addr, api, isoDay, site, useApi } from '../lib/api';

const FIELDS = [
  { name: 'name', label: 'Full name', required: true },
  { name: 'phone', label: 'Phone', type: 'tel', required: true },
  { name: 'currentAddress', label: 'Current address', type: 'textarea', required: true },
  { name: 'moveInDate', label: 'When would you like to move in?', type: 'date', required: true },
  { name: 'people', label: 'How many people will live there?', type: 'number', required: true },
  { name: 'employment', label: 'Your work situation', type: 'select', required: true },
  { name: 'yearlyIncome', label: 'Yearly income before tax (£)', type: 'number', required: true },
  { name: 'pets', label: 'I have pets', type: 'checkbox' },
  { name: 'notes', label: 'Anything else we should know? (optional)', type: 'textarea' },
];

export default function Apply() {
  const { token } = useParams();
  const { data, error } = useApi(`/apply/${token}`);
  return (
    <div className="auth-page">
      <AuthTop />
      <div style={{ padding: 20 }}>
        <Card className="narrow">
          {error ? (
            <>
              <h1>Form not found</h1>
              <p>{error.message}</p>
            </>
          ) : (
            data && <ApplyForm data={data} token={token} />
          )}
        </Card>
      </div>
      <SiteFooter />
    </div>
  );
}

function ApplyForm({ data, token }) {
  const [v, setV] = useState({ name: data.name, phone: data.phone, moveInDate: isoDay(), people: 1 }),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(data.complete);
  if (done)
    return (
      <>
        <h1>Thank you</h1>
        <p>
          {site.agency.name} has received your application for {addr(data.address)} and will contact you.
        </p>
      </>
    );
  const submit = async e => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await api(`/apply/${token}`, { method: 'POST', body: v });
      setDone(true);
    } catch (x) {
      setErr(x.message);
    }
    setBusy(false);
  };
  return (
    <>
      <h1>Your application</h1>
      <p>
        For {addr(data.address)}. {site.agency.name} will use your answers to consider your application and will reply
        to {data.email}.
      </p>
      <form className="form" onSubmit={submit}>
        {FIELDS.map(f => (
          <FormField
            key={f.name}
            f={f.name === 'employment' ? { ...f, options: data.employment.map(x => [x, x]) } : f}
            value={v[f.name]}
            set={x => setV(o => ({ ...o, [f.name]: x }))}
          />
        ))}
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? 'Sending…' : 'Send application'}
        </Button>
      </form>
    </>
  );
}
