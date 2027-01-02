// Uploaded files: their content is in the files table, their details in the record they belong to
import { db, repo } from '../core/db.js';
import { fail } from '../core/http.js';
import { checkId } from '../core/validate.js';
import { where } from './lookups.js';

const MIME = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export function storeFile(b, { propertyId = null, tenancyId = null }) {
  const fileName = String(b.fileName).trim().slice(0, 200),
    mime = MIME[fileName.split('.').pop().toLowerCase()] || fail(400, 'Upload a PDF, image or Word document');
  const content = Buffer.from(String(b.data).replace(/^data:[^,]*,/, ''), 'base64');
  if (!content.length) fail(400, 'The file is empty');
  if (content.length > 10e6) fail(400, 'Files can be up to 10 MB');
  const fileId = repo.nextId(
    'files',
    Math.max(0, ...where('properties', () => true).flatMap(x => (x.detail?.files || []).map(f => +f.fileId || 0))),
  );
  db.prepare('INSERT INTO files (id, property_id, tenancy_id, name, mime, content) VALUES (?, ?, ?, ?, ?, ?)').run(
    fileId,
    propertyId,
    tenancyId,
    fileName,
    mime,
    content,
  );
  return { fileName, fileUrl: `/api/files/${fileId}`, fileId };
}

export function sendFile(res, id) {
  const f = db.prepare('SELECT * FROM files WHERE id = ?').get(checkId(id));
  if (!f) fail(404, 'not found');
  res.setHeader('x-content-type-options', 'nosniff');
  res.attachment(f.name);
  res.type(f.mime);
  res.send(Buffer.from(f.content));
}
