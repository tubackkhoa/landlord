// Sends an email about a tenancy and keeps it in the tenancy (detail.emails)
import crypto from 'node:crypto';
import { repo, transaction } from '../core/db.js';
import { sendGmail } from './gmail.js';

// Sends one email and keeps it with the tenancy (detail.emails), text included, so an agent can read it and send it again
export const stamp = (who, message, user, about) => ({
  id: crypto.randomUUID(),
  ...who,
  to: message.to,
  at: new Date().toISOString(),
  by: user?.name || 'System',
  about,
  subject: message.subject,
  text: message.text,
  html: message.html,
  ...(message.attachments?.length && {
    documents: message.attachments.map(a => a.fileName),
    fileIds: message.attachments.map(a => a.fileId).filter(Boolean),
  }),
});
export const keep = (id, entries) => {
  const t = id && repo.get('tenancies', id);
  if (t) repo.update('tenancies', id, { detail: { ...t.detail, emails: [...(t.detail?.emails || []), ...entries] } });
};

export async function sendAndKeep(id, user, who, about, message) {
  const entry = { ...stamp(who, message, user, about), ...(await sendGmail(message)) };
  if (id) transaction(() => keep(id, [entry]));
  if (entry.status === 'failed') console.error(`email for tenancy ${id} failed: ${entry.error}`);
  return entry;
}
