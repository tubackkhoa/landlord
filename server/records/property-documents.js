// Documents of a property (detail.files). A certificate here also updates the certificates resource.
import { db, repo } from '../core/db.js';
import { uniq } from '../core/format.js';
import { fail } from '../core/http.js';
import { checkBody, checkId, need, oneOf, validDate } from '../core/validate.js';
import { storeFile } from './files.js';
import { create } from './index.js';
import { save, where } from './lookups.js';

// ---- Property documents: metadata in property.detail.files, content in the files table ----
const DOC_TYPES = ['epc-certificate', 'eicr-certificate', 'gas-certificate', 'other'];
const docsProperty = id => repo.get('properties', checkId(id)) || fail(404, 'not found');
const setCertificate = (propertyId, certificateType, certificateExpiresAt) => {
  if (certificateType === 'other') return;
  const c = where('certificates', c => c.propertyId === propertyId && c.certificateType === certificateType)[0];
  c
    ? save('certificates', c.id, { certificateExpiresAt, landlordUpload: undefined })
    : create('certificates', { propertyId, certificateType, certificateExpiresAt });
};
const latestExpiry = (files, type) => files.findLast(f => f.fileType === type)?.expiresAt || null;

export function addDocument(propertyId, b) {
  const p = docsProperty(propertyId);
  checkBody(b);
  oneOf(b.fileType, DOC_TYPES, 'Document type');
  need(b, { fileName: 'File', data: 'File' });
  const expiresAt = validDate(b.expiresAt, 'Expiry date');
  if (b.fileType !== 'other' && !expiresAt) fail(400, 'Certificates need an expiry date');
  const file = {
    fileType: b.fileType,
    ...storeFile(b, { propertyId: p.id }),
    documentName: b.documentName || null,
    expiresAt,
    fileData: null,
  };
  save('properties', p.id, { detail: { ...p.detail, files: [...(p.detail?.files || []), file] } });
  setCertificate(p.id, b.fileType, expiresAt);
  return file;
}

export function editDocument(propertyId, fileId, b) {
  const p = docsProperty(propertyId);
  const files = p.detail?.files || [];
  const i = files.findIndex(f => String(f.fileId) === String(fileId));
  if (i < 0) fail(404, 'not found');
  const old = files[i];
  const next = {
    ...old,
    ...(b.fileName && { fileName: String(b.fileName) }),
    ...(b.fileType && { fileType: b.fileType }),
    ...('expiresAt' in b && { expiresAt: validDate(b.expiresAt, 'Expiry date') }),
  };
  oneOf(next.fileType, [...DOC_TYPES, old.fileType], 'Document type');
  files[i] = next;
  save('properties', p.id, { detail: { ...p.detail, files } });
  for (const t of uniq([old.fileType, next.fileType]))
    if (t.endsWith('certificate')) setCertificate(p.id, t, latestExpiry(files, t));
  return next;
}

export function removeDocument(propertyId, fileId) {
  const p = docsProperty(propertyId);
  const all = p.detail?.files || [];
  const f = all.find(f => String(f.fileId) === String(fileId)) || fail(404, 'not found');
  const files = all.filter(x => x !== f);
  save('properties', p.id, { detail: { ...p.detail, files } });
  db.prepare('DELETE FROM files WHERE id = ? AND property_id = ?').run(+f.fileId || 0, p.id);
  if (f.fileType.endsWith('certificate')) setCertificate(p.id, f.fileType, latestExpiry(files, f.fileType));
  return { ok: true };
}
