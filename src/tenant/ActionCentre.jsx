import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ContactCard, FeedbackCard } from '../components/SiteInfo';
import { Card, Page } from '../components/ui';
import { fmtDate } from '../lib/api';
import { loading, stepIndex, useTenant } from './common';
import { MoveInChecklist } from './MoveInChecklist';

export function ActionCentre() {
  const { data: me, error, reload } = useTenant();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);
  if (!me) return loading(error);
  const ms = Math.max(0, new Date(me.summary?.startDate) - now);
  const parts = [
    [864e5, 'DAYS'],
    [36e5, 'HRS'],
    [6e4, 'MIN'],
    [1e3, 'SEC'],
  ].map(([u, l], i, a) => [String(Math.floor((i ? ms % a[i - 1][0] : ms) / u)).padStart(2, '0'), l]);
  return (
    <Page title="Your Action Centre" sub="All your tasks and reminders in one place.">
      <div className="grid side wide-first">
        <div>
          <Card>
            {me.actions.length ? (
              me.actions.map((a, i) => <p key={i}>{a.to ? <Link to={a.to}>{a.title}</Link> : a.title}</p>)
            ) : (
              <>
                <h3>No actions right now</h3>
                <p className="muted">
                  There are no tasks or reminders at the moment. We'll show your next steps here once they're ready. For
                  a full summary of your tenancy, visit your{' '}
                  <Link to={`/tenant/${me.tenant.id}/tenancy-home/overview`}>homepage</Link>.
                </p>
              </>
            )}
          </Card>
          {stepIndex(me) > 0 && <MoveInChecklist me={me} reload={reload} />}
        </div>
        <div>
          {me.summary?.startDate && (
            <Card title="Move in countdown">
              {ms === 0 ? (
                <p>Your tenancy started on {fmtDate(me.summary?.startDate)}.</p>
              ) : (
                <div className="countdown">
                  {parts.map(([v, l]) => (
                    <div key={l}>
                      <b>{v}</b>
                      <small>{l}</small>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
          <ContactCard />
          <FeedbackCard />
        </div>
      </div>
    </Page>
  );
}
