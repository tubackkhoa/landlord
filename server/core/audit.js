// Activity log of an agency's accounts: who changed what. Kept for a year in the agency's own database, never edited.
// `admin` marks entries about admins or the agency itself; the platform only gets to see those.
import { db } from './db.js';

export const PLATFORM = { name: 'Smart Props', platform: true }; // stands in for the signed-in user when the super admin acts

export function log(user, action, target = '', { detail = '', admin = false } = {}) {
  const now = new Date();
  db.prepare('DELETE FROM audit WHERE at < ?').run(new Date(now - 365 * 864e5).toISOString());
  db.prepare('INSERT INTO audit (at, actor, platform, action, target, detail, admin) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    now.toISOString(),
    user?.name || 'System',
    user?.platform ? 1 : 0,
    action,
    target,
    detail,
    admin ? 1 : 0,
  );
}

export const recent = ({ adminOnly = false } = {}) =>
  db
    .prepare(
      `SELECT id, at, actor, platform, action, target, detail FROM audit ${adminOnly ? 'WHERE admin = 1' : ''} ORDER BY id DESC LIMIT 50`,
    )
    .all()
    .map(x => ({ ...x, platform: !!x.platform }));
