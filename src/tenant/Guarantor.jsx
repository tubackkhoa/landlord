import { useState } from 'react';
import { FaCheckCircle } from 'react-icons/fa';
import { Button, Card, Page } from '../components/ui';
import { useSave } from '../components/useSave';
import { fmtDate, TITLES } from '../lib/api';
import { loading, useTenant, write } from './common';

export function ProvideGuarantor() {
  const { data: me, reload, error } = useTenant();
  const [v, setV] = useState({});
  const [edit, setEdit] = useState(false);
  const { save, busy, error: saveError } = useSave();
  if (!me) return loading(error);
  const g = me.state.guarantor,
    t = me.tenant.id;
  const same = (v.email || '').trim().toLowerCase() === me.tenant.email.toLowerCase();
  const submit = e => {
    e.preventDefault();
    save(async () => {
      await write('guarantor', t, g ? 'PUT' : 'POST', v);
      setEdit(false);
      reload();
    });
  };
  const remove = () =>
    confirm('Withdraw this guarantor request?') &&
    save(async () => {
      await write('guarantor', t, 'DELETE');
      setV({});
      setEdit(false);
      reload();
    });
  return (
    <Page>
      <Card title="Guarantor request form" className="narrow">
        {me.tenant.guarantorName && (
          <p>
            Your agent already has a guarantor for this tenancy: <b>{me.tenant.guarantorName}</b>.
          </p>
        )}
        {g && !edit ? (
          <>
            <p>
              <FaCheckCircle color="#5cb85c" /> Request sent to {g.firstName} {g.lastName} ({g.email}) on{' '}
              {fmtDate(g.requestedAt)}.
            </p>
            {saveError}
            <p style={{ display: 'flex', gap: 10 }}>
              <Button
                variant="outline"
                onClick={() => {
                  setV(g);
                  setEdit(true);
                }}
              >
                Edit
              </Button>
              <Button variant="ghost" disabled={busy} onClick={remove}>
                Withdraw request
              </Button>
            </p>
          </>
        ) : (
          !me.tenant.guarantorName && (
            <form className="form" onSubmit={submit}>
              <label>
                Title
                <select className="input" value={v.title || ''} onChange={e => setV({ ...v, title: e.target.value })}>
                  {['', ...TITLES].map(o => (
                    <option key={o} value={o}>
                      {o || 'Choose title'}
                    </option>
                  ))}
                </select>
              </label>
              {[
                ['firstName', 'First name'],
                ['lastName', 'Last name'],
                ['email', 'Email (this should not be the same email address as the tenant)'],
                ['phone', 'Phone number'],
              ].map(([k, l]) => (
                <label key={k}>
                  {l}
                  <input
                    className="input"
                    required={k !== 'phone'}
                    type={k === 'email' ? 'email' : 'text'}
                    value={v[k] || ''}
                    onChange={e => setV({ ...v, [k]: e.target.value })}
                  />
                </label>
              ))}
              {same && <p className="error">Your guarantor needs a different email address from yours.</p>}
              {saveError}
              <p style={{ display: 'flex', gap: 10 }}>
                <Button type="submit" disabled={same || busy}>
                  {g ? 'Save changes' : 'Submit'}
                </Button>
                {g && (
                  <Button type="button" variant="ghost" onClick={() => setEdit(false)}>
                    Cancel
                  </Button>
                )}
              </p>
            </form>
          )
        )}
      </Card>
    </Page>
  );
}
