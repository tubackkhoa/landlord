// What to arrange before moving in. The tenant ticks each part off; nothing here is sent to anyone.
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Badge, Button, Card } from '../components/ui';
import { api, useApi } from '../lib/api';

const Out = ({ to, children }) => (
  <a href={to} target="_blank" rel="noreferrer">
    {children}
  </a>
);
const TASKS = [
  [
    'broadband',
    'Broadband',
    (me, deals) => (
      <ul>
        <li>
          Compare packages and choose one.{' '}
          {deals ? (
            <Link to={`/broadband/${me.tenant.id}`}>See the deals</Link>
          ) : (
            <Out to="https://checker.ofcom.org.uk/">Check what is available at your new address (Ofcom)</Out>
          )}
        </li>
        <li>Book early: a new connection can take a few weeks.</li>
      </ul>
    ),
  ],
  [
    'utilities',
    'Set up utilities',
    () => (
      <ul>
        <li>
          Tell the gas, electricity and water suppliers your move-in date.{' '}
          <Out to="https://www.findmysupplier.energy/">Find your energy supplier</Out>
        </li>
        <li>
          Contact the council about council tax. <Out to="https://www.gov.uk/find-local-council">Find your council</Out>
        </li>
        <li>Compare energy deals once the account is in your name.</li>
      </ul>
    ),
  ],
  [
    'details',
    'Update your details',
    () => (
      <>
        <ul>
          <li>Give your bank, employer and GP your new address.</li>
          <li>
            <Out to="https://www.gov.uk/register-to-vote">Register to vote</Out> again at the new address.
          </li>
          <li>
            Ask <Out to="https://www.royalmail.com/personal/receiving-mail/redirection">Royal Mail</Out> to redirect
            your post.
          </li>
          <li>
            Change the address on your <Out to="https://www.gov.uk/change-address-driving-licence">driving licence</Out>
            , and ask about a parking permit.
          </li>
        </ul>
        <p className="muted">Tip: start with your bank and GP.</p>
      </>
    ),
  ],
  [
    'prepare',
    'Prepare for move-in',
    () => (
      <>
        <ul>
          <li>Book a removal company or a van.</li>
          <li>Pack a bag for the first night.</li>
          <li>Arrange contents insurance for your belongings.</li>
        </ul>
        <p className="muted">Tip: on the first day, take photos of every room and of the meter readings.</p>
      </>
    ),
  ],
];

export function MoveInChecklist({ me, reload }) {
  const { data: offers } = useApi('/tenant/broadband'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    done = me.state.moveInTasks,
    n = done.length;
  const mark = async (key, value) => {
    setBusy(true);
    setError('');
    try {
      await api(`/tenant/move-in-tasks/${key}?t=${me.tenant.id}`, { method: 'PUT', body: { done: value } });
      reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card
      title="Move-in checklist"
      extra={
        <span className="muted">
          {n} of {TASKS.length} done
        </span>
      }
    >
      <progress className="tasks-progress" value={n} max={TASKS.length} aria-label="Move-in checklist progress" />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {TASKS.map(([key, title, body]) => {
        const ok = done.includes(key);
        return (
          <details key={key} className="ll-box task">
            <summary>
              <b>{title}</b> <Badge tone={ok ? 'green' : 'grey'}>{ok ? 'Done' : 'Not started'}</Badge>
            </summary>
            {body(me, offers?.length > 0)}
            <Button variant={ok ? 'ghost' : 'outline'} disabled={busy} onClick={() => mark(key, !ok)}>
              {ok ? 'Mark as not done' : 'Mark as done'}
            </Button>
          </details>
        );
      })}
    </Card>
  );
}
