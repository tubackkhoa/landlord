// Services without a provider yet, with example results (server/tenancies/test-services.js). Only agents see this, and a tenancy never changes.
import { useState } from 'react';
import { api, fmtDate, useApi } from '../lib/api';
import { Badge, Button, Card } from './ui';

export function TestServicesSetting({ isAdmin }) {
  const { data, reload } = useApi('/test-services'),
    [err, setErr] = useState('');
  if (!data) return null;
  const set = async on => {
    setErr('');
    try {
      await api('/test-services', { method: 'PUT', body: { on } });
    } catch (e) {
      setErr(e.message);
    }
    reload();
  };
  return (
    <Card
      title="Test services"
      extra={<Badge tone={data.on ? 'amber' : 'grey'}>{data.on ? 'On, example data' : 'Off'}</Badge>}
    >
      <p>
        These services need a contract with another company. Until then you can walk through them on a tenancy with
        example results. Nobody is really checked, registered or contacted, and tenants and landlords don't see it.
      </p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Service</th>
              <th>What it does</th>
              <th>Needed for real use</th>
            </tr>
          </thead>
          <tbody>
            {data.services.map(s => (
              <tr key={s.key}>
                <td>{s.name}</td>
                <td>{s.does}</td>
                <td>{s.needs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      {isAdmin ? (
        <p>
          <Button variant={data.on ? 'outline' : 'primary'} onClick={() => set(!data.on)}>
            {data.on ? 'Switch off' : 'Switch on'}
          </Button>
        </p>
      ) : (
        <p className="muted">Only an agency admin can change this.</p>
      )}
    </Card>
  );
}

export function TestServices({ id }) {
  const path = `/tenancies/${id}/test-services`,
    { data, reload } = useApi(path),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('');
  if (!data?.on) return null;
  const go = async (method, body) => {
    setBusy(true);
    setErr('');
    try {
      await api(path, { method, body });
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
    reload();
  };
  const run = (service, outcome) => go('POST', { service, outcome }),
    done = data.services.filter(s => data.results[s.key]).length;
  return (
    <Card title="Test services" extra={<Badge tone="amber">TEST, example data</Badge>}>
      <details className="ll-box task">
        <summary>
          <b>Walk through the services that have no provider yet</b>{' '}
          <span className="muted">
            {done} of {data.services.length} tried
          </span>
        </summary>
        <p className="error">
          Nothing here is real. Do not use it to decide about a tenant: do the real checks as usual.
        </p>
        <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button disabled={busy} onClick={() => run('all', 'ok')}>
            Try them all
          </Button>
          {done > 0 && (
            <Button variant="ghost" disabled={busy} onClick={() => go('DELETE')}>
              Clear the results
            </Button>
          )}
        </p>
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
        {data.services.map(s => {
          const r = data.results[s.key];
          return (
            <div key={s.key} className="reminder" style={{ flexWrap: 'wrap', gap: 10 }}>
              <span style={{ flex: '1 1 260px' }}>
                <b>{s.name}</b>{' '}
                {r && (
                  <>
                    <Badge tone="amber">TEST</Badge>{' '}
                    <Badge tone={r.outcome === 'ok' ? 'green' : 'red'}>{r.outcome === 'ok' ? 'OK' : 'Problem'}</Badge>
                  </>
                )}
                <div className="muted">{r ? `Tried on ${fmtDate(r.date)}` : s.does}</div>
                {r?.lines.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
              </span>
              <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button variant="outline" disabled={busy} aria-label={`Try ${s.name}`} onClick={() => run(s.key, 'ok')}>
                  Try
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  aria-label={`Try ${s.name} with a problem`}
                  onClick={() => run(s.key, 'problem')}
                >
                  Try a problem
                </Button>
              </span>
            </div>
          );
        })}
      </details>
    </Card>
  );
}
