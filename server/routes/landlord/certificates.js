// Certificates, stored in the agent's certificates resource, and the files a landlord may open
import { repo } from '../../core/db.js';
import { today } from '../../core/format.js';
import { fail, tx } from '../../core/http.js';
import { sendFile } from '../../records/files.js';
import { addDocument, removeDocument } from '../../records/property-documents.js';
import { agreementOf } from '../../tenancies/lifecycle.js';
import { capturedFor, iso, landlordIdFor, myProperties, myProperty } from './scope.js';
import { rawTenancies } from './tenancies.js';
import { futureDate, text } from './validate.js';

// ---------- certificates (stored in the agent's certificates resource) ----------
export const CERTS = { epc: 'epc-certificate', gasSafety: 'gas-certificate', eicr: 'eicr-certificate' };
const certRows = (p, type) =>
  repo
    .list('certificates', { where: { propertyId: String(p.id) }, limit: 1000 })
    .results.filter(c => c.certificateType === CERTS[type]);

// The uploaded file behind a certificate. Imported documents only have a link to the old system, so they can't be opened
const storedFile = (p, type, expiresAt) =>
  (p.detail?.files || []).findLast(
    f =>
      f.fileType === CERTS[type] &&
      String(f.fileUrl).startsWith('/api/files/') &&
      (f.expiresAt || '').slice(0, 10) === expiresAt.slice(0, 10),
  );
const isMine = (req, c) => !!c.landlordUpload && req.user.landlordIds.includes(c.landlordUpload.landlordId);
const certRow = (p, type) => certRows(repo.get('properties', p.id), type)[0]; // the one that addDocument and removeDocument keep up to date

export function safetyDoc(req, p, type) {
  const c = certRows(p, type)
    .filter(c => c.certificateExpiresAt)
    .sort((a, b) => b.certificateExpiresAt.localeCompare(a.certificateExpiresAt))[0];
  if (!c)
    return {
      type,
      expiresAt: null,
      hasDocument: false,
      status: 'missing',
      addedAt: null,
      canEdit: false,
      canUpload: true,
    };
  const cap = capturedFor(req, p.id)?.safety?.find(s => s.type === type),
    expired = c.certificateExpiresAt.slice(0, 10) < today(),
    mine = isMine(req, c),
    file = storedFile(p, type, c.certificateExpiresAt);
  return {
    type,
    fileUrl: file ? `/api/landlord/files/${file.fileId}` : null,
    expiresAt: iso(c.certificateExpiresAt),
    hasDocument: true,
    status: expired ? 'expired' : 'uploaded',
    addedAt: c.landlordUpload?.addedAt ?? cap?.addedAt ?? null,
    fileName: mine ? c.landlordUpload.fileName : null,
    canEdit: mine,
    canUpload: expired,
  };
}
const certType = req =>
  Object.hasOwn(CERTS, req.params.type) ? req.params.type : fail(400, 'unknown certificate type');

export function certificateRoutes(r) {
  // Certificates are stored with the property's documents, where the agent finds them. Agent-supplied ones are read-only here.
  r.post(
    '/property/:id/safety/:type',
    tx(req => {
      const p = myProperty(req),
        type = certType(req),
        b = req.body || {};
      const expiresAt = futureDate(b.expiresAt, 'expiry date'),
        fileName = text(b.fileName, 'file name', { required: true });
      if (typeof b.data !== 'string' || !b.data) fail(400, 'choose the certificate file');
      const rows = certRows(p, type),
        mine = rows.find(c => isMine(req, c));
      if (!mine && rows.some(c => c.certificateExpiresAt && c.certificateExpiresAt.slice(0, 10) >= today()))
        fail(409, 'a valid certificate is already on file');
      const before = mine ? (mine.landlordUpload.before ?? null) : (certRow(p, type)?.certificateExpiresAt ?? null); // comes back when the landlord removes theirs
      if (mine?.landlordUpload.fileId) removeDocument(p.id, mine.landlordUpload.fileId);
      const file = addDocument(p.id, {
        fileType: CERTS[type],
        fileName,
        data: b.data,
        expiresAt,
        documentName: 'Uploaded by the landlord',
      });
      repo.update('certificates', certRow(p, type).id, {
        landlordUpload: {
          landlordId: landlordIdFor(req, p),
          fileName: file.fileName,
          fileId: file.fileId,
          addedAt: new Date().toISOString(),
          before,
        },
      });
      return safetyDoc(req, myProperty(req), type);
    }),
  );
  r.delete(
    '/property/:id/safety/:type',
    tx(req => {
      const p = myProperty(req),
        type = certType(req),
        rows = certRows(p, type),
        mine = rows.find(c => isMine(req, c));
      if (!mine) {
        if (rows.some(c => c.certificateExpiresAt)) fail(403, 'this certificate was added by your agent');
        fail(404, 'no certificate on file');
      }
      if (mine.landlordUpload.fileId && p.detail?.files?.some(f => f.fileId === mine.landlordUpload.fileId))
        removeDocument(p.id, mine.landlordUpload.fileId);
      repo.update('certificates', mine.id, {
        certificateExpiresAt: mine.landlordUpload.before ?? null,
        landlordUpload: null,
      });
      return safetyDoc(req, myProperty(req), type);
    }),
  );
}

export function fileRoutes(r) {
  // Files a landlord may open: certificates of their properties, and the agreements of the tenancies there
  r.get('/files/:id', (req, res) => {
    const id = +req.params.id,
      certs = Object.values(CERTS);
    const ok = myProperties(req).some(
      p =>
        (p.detail?.files || []).some(f => f.fileId === id && certs.includes(f.fileType)) ||
        rawTenancies(p).some(t => agreementOf(t)?.fileId === id),
    );
    if (!ok) fail(404, 'not found');
    sendFile(res, id);
  });
}
