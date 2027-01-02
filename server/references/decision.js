// The agent checks each part of the form, then accepts, rejects or sends it back with a note
import { fail } from '../core/http.js';
import { addFeed, keepable, referencesOf, save, text } from './store.js';

export function decideReferences(tenantId, b, by) {
  const x = referencesOf(tenantId),
    at = new Date().toISOString(),
    decided = x.passedAt || x.rejectedAt;
  if (b?.result === 'reopened') {
    if (!decided) fail(409, 'There is no decision to take back');
    const { passedAt, passedBy, rejectedAt, rejectedBy, ...rest } = x;
    save(tenantId, rest);
    return addFeed(tenantId, by, 'Reopened the references');
  }
  if (!x.submittedAt) fail(409, 'This tenant has not sent the form yet');
  if (decided) fail(409, 'These references are already decided. Reopen them first');
  if (b?.result === 'passed') {
    save(tenantId, { ...x, passedAt: at, passedBy: by });
    return addFeed(tenantId, by, 'Accepted the applicant');
  }
  if (b?.result === 'rejected') {
    save(tenantId, { ...x, rejectedAt: at, rejectedBy: by });
    return addFeed(tenantId, by, 'Rejected the applicant');
  }
  if (b?.result !== 'returned') fail(400, 'result must be passed, rejected, returned or reopened');
  const note = text(b.note, 'What the tenant should change', { max: 1000 });
  save(tenantId, { ...keepable(x), files: x.files, answers: x.answers, note });
  addFeed(tenantId, by, `Sent the form back: ${note}`);
}
