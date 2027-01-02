import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge, Button, Card } from '../../components/ui';
import { api, fmtDate, useApi } from '../../lib/api';

const GMAIL_RESULT = {
  cancelled: 'Connecting Gmail was cancelled.',
  expired: 'That attempt expired. Please try again.',
  failed: 'Something went wrong while connecting Gmail. Please try again.',
  no_permission: "Gmail wasn't connected: tick “Send email on your behalf” when Google asks.",
  unavailable: "Google sign-in isn't set up on the server.",
};

export function GmailCard() {
  const { data: g, reload } = useApi('/gmail/status');
  const [sp] = useSearchParams();
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(null);
  if (!g) return null;
  const run = async fn => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: await fn() });
    } catch (e) {
      setMsg({ err: e.message });
    }
    setBusy(false);
    reload();
  };
  const result = !msg && !g.ready && GMAIL_RESULT[sp.get('gmail')];
  return (
    <Card
      title="Gmail"
      extra={
        <Badge tone={g.ready ? 'green' : g.needsReconnect ? 'red' : 'grey'}>
          {g.ready ? 'Connected' : g.needsReconnect ? 'Reconnect needed' : 'Not connected'}
        </Badge>
      }
    >
      <p>
        {g.ready ? (
          <>
            Tenants are emailed from <b>{g.email}</b>.
          </>
        ) : g.needsReconnect ? (
          <>
            Google no longer accepts the connection to <b>{g.email}</b>. Connect it again to email tenants.
          </>
        ) : (
          'Connect the Gmail account that tenants should be emailed from. The app can only send email, not read it.'
        )}
      </p>
      {result && (
        <p className="error" role="alert">
          {result}
        </p>
      )}
      {msg?.err && (
        <p className="error" role="alert">
          {msg.err}
        </p>
      )}
      {msg?.ok && <p role="status">{msg.ok}</p>}
      {!g.available ? (
        <p className="muted">{GMAIL_RESULT.unavailable}</p>
      ) : (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {g.ready && (
            <Button
              disabled={busy}
              onClick={() =>
                run(async () => `Test email sent to ${(await api('/gmail/test', { method: 'POST' })).to}.`)
              }
            >
              {busy ? 'Please wait…' : 'Send a test email'}
            </Button>
          )}
          <a className={'btn ' + (g.ready ? 'outline' : 'primary')} href="/api/gmail/start">
            {g.ready ? 'Use another account' : 'Connect Gmail'}
          </a>
          {g.email && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api('/gmail', { method: 'DELETE' });
                  return 'Gmail disconnected.';
                })
              }
            >
              Disconnect
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

// Keys are saved on the server and never shown again: only their last four characters
export function StripeCard({ isAdmin }) {
  const { data, reload } = useApi('/connections'),
    [key, setKey] = useState(''),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(null),
    c = data?.find(x => x.provider === 'stripe');
  if (!c) return null;
  const run = async (path, method, body, ok) => {
    setBusy(true);
    setMsg(null);
    try {
      await api('/connections/stripe/' + path, { method, body });
      setKey('');
      setMsg({ ok });
    } catch (e) {
      setMsg({ err: e.message });
    }
    setBusy(false);
    reload();
  };
  const MODE = { off: ['Off', 'grey'], test: ['Test mode', 'amber'], live: ['Live', 'green'] },
    [label, tone] = MODE[c.mode];
  const LIVE =
    'Switch online payments to live? Tenants can then pay real money online. First check in Stripe which bank account it is paid out to.';
  return (
    <Card title="Stripe: online payments" extra={<Badge tone={tone}>{label}</Badge>}>
      <p>
        Tenants can pay their first rent and deposit online, on Stripe's own page. Start with a test key: only agents
        can then try a pretend payment. Switch to live when Stripe has approved your business.
      </p>
      {['test', 'live'].map(m => {
        const k = c.keys[m];
        return (
          <div key={m} className="reminder">
            <span>
              <b>{m === 'test' ? 'Test key' : 'Live key'}</b>
              <div className={k?.broken ? 'error' : 'muted'}>
                {!k
                  ? 'Not added'
                  : k.broken
                    ? 'This key can no longer be read. Add it again.'
                    : `Ends in ${k.ending}, added by ${k.addedBy} on ${fmtDate(k.addedAt)}`}
              </div>
            </span>
            {isAdmin && k && (
              <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {c.mode === m ? (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => run('mode', 'PUT', { mode: 'off' }, 'Online payments are off.')}
                  >
                    Switch off
                  </Button>
                ) : (
                  !k.broken && (
                    <Button
                      disabled={busy}
                      onClick={() =>
                        (m === 'test' || confirm(LIVE)) &&
                        run(
                          'mode',
                          'PUT',
                          { mode: m },
                          m === 'test' ? 'Test mode is on.' : 'Tenants can now pay online.',
                        )
                      }
                    >
                      Use {m}
                    </Button>
                  )
                )}
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    confirm(`Remove the ${m} key?`) && run(`key/${m}`, 'DELETE', undefined, 'Key removed.')
                  }
                >
                  Remove
                </Button>
              </span>
            )}
          </div>
        );
      })}
      {msg?.err && (
        <p className="error" role="alert">
          {msg.err}
        </p>
      )}
      {msg?.ok && <p role="status">{msg.ok}</p>}
      {!c.available ? (
        <p className="muted">The server isn't set up to store keys.</p>
      ) : !isAdmin ? (
        <p className="muted">Only an agency admin can change this.</p>
      ) : (
        <form
          className="form"
          autoComplete="off"
          onSubmit={e => {
            e.preventDefault();
            run('key', 'PUT', { key }, 'Stripe accepted the key.');
          }}
        >
          <label>
            Add or replace a secret key
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              required
              placeholder="sk_test_… or sk_live_…"
              value={key}
              onChange={e => setKey(e.target.value)}
            />
          </label>
          <p className="muted">
            You find it in Stripe under Developers &gt; API keys. A restricted key that may only write Checkout Sessions
            is safest.
          </p>
          <Button type="submit" disabled={busy}>
            {busy ? 'Please wait…' : 'Save key'}
          </Button>
        </form>
      )}
    </Card>
  );
}
