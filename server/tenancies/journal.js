// The activity log of one tenancy (detail.log), newest last. Same shape as the imported entries.
import { repo } from '../core/db.js';

export function note(id, user, text) {
  const t = repo.get('tenancies', id);
  if (!t) return;
  const entry = {
    user: { id: user?.id ?? null, name: user?.name || 'System' },
    createdAt: new Date().toISOString(),
    eventMessage: [text],
  };
  repo.update('tenancies', t.id, { detail: { ...t.detail, log: [...(t.detail?.log || []), entry] } });
}
