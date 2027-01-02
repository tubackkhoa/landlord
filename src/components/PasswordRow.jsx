// Settings of tenants and landlords: a password is always chosen through a link sent to their own address
import { useState } from 'react';
import { useSession } from '../auth/session';
import { api } from '../lib/api';
import { Button } from './ui';

export function PasswordRow() {
  const { user, role } = useSession().session,
    [msg, setMsg] = useState(''),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    setErr('');
    try {
      await api('/auth/password-link', { method: 'POST', body: { role, email: user.email } });
      setMsg(`We've emailed a link to ${user.email}. It works for an hour.`);
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };
  return (
    <div className="reminder">
      <span>
        <b>Password</b>
        <div className="muted">
          {msg || 'Choose or change your password through a link in your email. Signing in with Google keeps working.'}
        </div>
        {err && (
          <div className="error" role="alert">
            {err}
          </div>
        )}
      </span>
      {!msg && (
        <Button variant="outline" disabled={busy} onClick={send}>
          {busy ? 'Sending…' : 'Email me a link'}
        </Button>
      )}
    </div>
  );
}
