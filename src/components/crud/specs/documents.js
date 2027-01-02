import { addr, CERT_TYPES } from '../../../lib/api';
import { day, f, FILE, opts, PROPERTY, readFile, req, TENANCY_DOCS } from '../fields';

const DOC_TYPES = [...opts(CERT_TYPES), ['other', 'Other document']];

export const certificatesSpec = {
  noun: 'certificate',
  name: r => `${CERT_TYPES[r.certificateType]} for ${addr(r.address)}`,
  fields: () => [f('certificateExpiresAt', 'Expiry date (empty = missing)', 'date')],
  read: r => ({ certificateExpiresAt: day(r.certificateExpiresAt) }),
  write: v => ({ certificateExpiresAt: v.certificateExpiresAt || null }),
};

export const documentsSpec = {
  noun: 'document',
  name: r => r.fileName,
  path: r => `/properties/${r.propertyId}/documents`,
  id: r => r.fileId,
  fields: r => [
    ...(r ? [] : [PROPERTY]),
    f('fileType', 'Document type', 'select', { ...req, options: DOC_TYPES }),
    f('expiresAt', 'Expiry date', 'date', { required: true, show: v => v.fileType !== 'other' }),
    ...(r ? [f('fileName', 'File name', 'text', req)] : [FILE]),
  ],
  read: r => ({ fileType: r.fileType, fileName: r.fileName, expiresAt: day(r.expiresAt) }),
  write: async (v, r) => ({
    fileType: v.fileType,
    expiresAt: v.expiresAt || null,
    fileName: r ? v.fileName : v.file.name,
    ...(!r && { data: await readFile(v.file) }),
  }),
};

export const tenancyDocumentsSpec = {
  noun: 'document',
  name: r => r.fileName,
  path: r => `/tenancies/${r.tenancyId}/documents`,
  id: r => r.fileId,
  addNote: 'The tenants can open it. The landlord can open the tenancy agreement.',
  fields: () => [f('type', 'Document type', 'select', { ...req, options: TENANCY_DOCS }), FILE],
  write: async v => ({ type: v.type, fileName: v.file.name, data: await readFile(v.file) }),
};
