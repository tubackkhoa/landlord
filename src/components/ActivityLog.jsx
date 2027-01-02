import { Card } from './ui';

// Entries from server/core/audit.js, newest first
export function ActivityLog({ entries, sub }) {
  return (
    <Card title="Recent activity">
      <p className="muted">{sub}</p>
      {!entries?.length ? (
        <p className="muted">{entries ? 'Nothing yet.' : 'Loading…'}</p>
      ) : (
        <ul className="activity">
          {entries.map(e => (
            <li key={e.id}>
              <time dateTime={e.at}>
                {new Date(e.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
              </time>
              <span>
                <b>{e.actor}</b>
                {e.platform && ' (platform)'} {e.action} {e.target && <b>{e.target}</b>} {e.detail}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
