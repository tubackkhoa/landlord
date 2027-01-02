import { db, repo } from '../core/db.js';
import { fail } from '../core/http.js';
import { checkBody, checkId, need, oneOf } from '../core/validate.js';
import { agreementOf, hasSignature } from '../tenancies/lifecycle.js';
import { storeFile } from './files.js';
import { save } from './lookups.js';

// ---- Tenancy documents (detail.files): the agreement that everyone signs, the tenancy guide, and others. Tenants see all of them, landlords the agreement ----
const TENANCY_DOCS = ['agreement', 'terms', 'guide', 'deposit', 'other'];
const docsTenancy = id => repo.get('tenancies', checkId(id)) || fail(404, 'not found');
const saveTenancyFiles = (t, files) => save('tenancies', t.id, { detail: { ...t.detail, files } });
const keepSigned = t => {
  if (agreementOf(t) && hasSignature(t))
    fail(
      409,
      'People have already signed this agreement. To replace it, first set the status back to Referencing, which clears the signatures.',
    );
};

export function addTenancyDocument(id, b, user) {
  const t = docsTenancy(id);
  checkBody(b);
  oneOf(b.type, TENANCY_DOCS, 'Document type');
  need(b, { fileName: 'File', data: 'File' });
  if (b.type === 'agreement') keepSigned(t);
  const file = {
    type: b.type,
    ...storeFile(b, { tenancyId: t.id }),
    addedAt: new Date().toISOString(),
    addedBy: user?.name || 'Agent',
  };
  saveTenancyFiles(t, [...(t.detail?.files || []), file]);
  return file;
}

export function removeTenancyDocument(id, fileId) {
  const t = docsTenancy(id),
    all = t.detail?.files || [],
    f = all.find(f => String(f.fileId) === String(fileId)) || fail(404, 'not found');
  if (f === agreementOf(t)) keepSigned(t);
  saveTenancyFiles(
    t,
    all.filter(x => x !== f),
  );
  db.prepare('DELETE FROM files WHERE id = ? AND tenancy_id = ?').run(f.fileId, t.id);
  return { ok: true };
}
