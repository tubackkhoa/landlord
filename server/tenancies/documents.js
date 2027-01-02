// What a tenant in England has to be given, and what there is of it for a tenancy. Checked on GOV.UK in December 2026:
//   before the tenancy is agreed   the written terms (in the agreement, or on their own)
//   before moving in               energy certificate, electrical report, gas record if there is gas
//   within 30 days of the deposit  how the deposit is protected
// The "How to rent" guide was withdrawn on 1 May 2026. An agency adds its own Tenancy Guide once (kv standard_documents) and it goes
// to every new tenancy; without one, tenants get a link to the government's guide.
import { db, repo } from '../core/db.js';
import { today } from '../core/format.js';
import { fail, tx } from '../core/http.js';
import { storeFile } from '../records/files.js';
import { tenancyOf } from './find.js';

export const GOV_GUIDE = {
  name: 'Assured periodic tenancies: a guide for tenants (GOV.UK)',
  url: 'https://www.gov.uk/assured-periodic-tenancies-tenants',
};
const STANDARD = 'standard_documents',
  TYPES = ['guide', 'other'];
const standard = () => repo.kvGet(STANDARD) || [];
const stored = id => !!db.prepare('SELECT 1 FROM files WHERE id = ?').get(+id || 0); // imported documents are only a name: their content was never here
const CERTS = [
  ['epc-certificate', 'Energy performance certificate (EPC)'],
  ['eicr-certificate', 'Electrical safety report (EICR)'],
  ['gas-certificate', 'Gas safety record'],
];

// The property's certificates that a tenant can open: the newest of each kind
export function certificatesOf(propertyId) {
  const files = repo.get('properties', propertyId)?.detail?.files || [];
  return CERTS.flatMap(([type, name]) => {
    const f = files.findLast(f => f.fileType === type && stored(f.fileId));
    return f
      ? [
          {
            type,
            name,
            fileId: f.fileId,
            fileName: f.fileName,
            expired: !!f.expiresAt && f.expiresAt.slice(0, 10) < today(),
          },
        ]
      : [];
  });
}

// For the agent, before contacting the tenants. status: ready, missing, expired, link (GOV.UK instead) or later
export function checklist(t) {
  const own = t.detail?.files || [],
    std = standard(),
    certs = certificatesOf(t.property.id),
    p = repo.get('properties', t.property.id),
    last = type => own.findLast(f => f.type === type);
  const row = (key, label, files, note, without = 'missing') => ({
    key,
    label,
    note,
    status: files.length ? 'ready' : without,
    files: files.map(f => f.fileName),
  });
  const guides = last('guide') ? [last('guide')] : std.filter(f => f.type === 'guide').slice(-1),
    others = [
      ...own.filter(f => f.type === 'other'),
      ...std.filter(f => f.type === 'other' && !own.some(o => o.fileId === f.fileId)),
    ];
  const hasGas = p?.detail?.propertyService?.gasKnown
    ? !!p.detail.propertyService.hasGas
    : !!p?.detail?.propertyService?.mprn ||
      repo.all('certificates').some(c => c.propertyId === t.property.id && c.certificateType === 'gas-certificate');
  return [
    row(
      'terms',
      'Tenancy agreement or written statement of terms',
      ['terms', 'agreement'].map(last).filter(Boolean),
      'Tenants must have the written terms before they sign or agree the tenancy.',
    ),
    {
      ...row(
        'guide',
        'Tenancy Guide',
        guides,
        'Without your own guide, tenants get a link to the GOV.UK guide for tenants.',
        'link',
      ),
    },
    ...CERTS.map(([type, label]) => {
      const c = certs.find(x => x.type === type),
        gas = type === 'gas-certificate';
      return {
        ...row(
          type,
          label,
          c ? [c] : [],
          gas && !hasGas ? 'Only needed if the property has gas.' : 'Tenants must have it before they move in.',
          gas && !hasGas ? 'optional' : 'missing',
        ),
        ...(c?.expired && { status: 'expired' }),
      };
    }),
    ...(t.detail?.deposit?.amount > 0
      ? [
          row(
            'deposit',
            'Deposit protection information',
            [last('deposit')].filter(Boolean),
            'Due within 30 days of receiving the deposit.',
            'later',
          ),
        ]
      : []),
    ...(others.length ? [row('other', 'Other documents', others, '')] : []),
  ];
}

// Puts the agency's standard documents on the tenancy, so what these tenants were given stays the same when the agency changes them
export function attachStandard(t, by) {
  const own = t.detail?.files || [],
    add = standard().filter((f, i, all) =>
      f.type === 'guide'
        ? !own.some(o => o.type === 'guide') && i === all.findLastIndex(x => x.type === 'guide')
        : !own.some(o => o.fileId === f.fileId),
    );
  if (!add.length) return t;
  return repo.update('tenancies', t.id, {
    detail: {
      ...t.detail,
      files: [
        ...own,
        ...add.map(f => ({
          type: f.type,
          fileName: f.fileName,
          fileUrl: `/api/files/${f.fileId}`,
          fileId: f.fileId,
          addedAt: new Date().toISOString(),
          addedBy: by,
        })),
      ],
    },
  });
}

// Everything the tenants of a tenancy can open, newest version of each kind first in the email. Expired certificates are left out
const NAMES = {
  agreement: 'Tenancy agreement',
  terms: 'Written statement of terms',
  guide: 'Tenancy Guide',
  deposit: 'Deposit protection information',
  other: 'Other document',
};

export function documentsOf(t) {
  const own = (t.detail?.files || []).filter(f => stored(f.fileId));
  return [
    ...own.map(f => ({ type: f.type, name: NAMES[f.type] || 'Document', fileId: f.fileId, fileName: f.fileName })),
    ...certificatesOf(t.property.id).filter(c => !c.expired),
  ];
}

// -> { attachments, linked }: what fits in one email; the rest is only in their account
const MAX_EMAIL = 15e6;

export function forEmail(t) {
  let size = 0;
  const attachments = [],
    linked = [];
  for (const d of documentsOf(t).filter(
    (d, i, all) => d.type === 'other' || i === all.findLastIndex(x => x.type === d.type),
  )) {
    const f = db.prepare('SELECT name, mime, content FROM files WHERE id = ?').get(d.fileId);
    const n = f.content.length;
    if (size + n > MAX_EMAIL) {
      linked.push(d);
      continue;
    }
    size += n;
    attachments.push({ ...d, mime: f.mime, content: Buffer.from(f.content) });
  }
  return { attachments, linked };
}

const adminOnly = req => {
  if (!req.user.isAdmin) fail(403, 'Only an agency admin can change these documents');
};

export function documentRoutes(app) {
  app.get('/api/tenancies/:id/checklist', (req, res) => res.json(checklist(tenancyOf(req))));
  app.get('/api/standard-documents', (req, res) => res.json(standard()));
  app.post(
    '/api/standard-documents',
    tx(req => {
      adminOnly(req);
      const b = req.body || {};
      if (!TYPES.includes(b.type)) fail(400, 'Choose a document type');
      if (!b.fileName || !b.data) fail(400, 'File is required');
      const f = { type: b.type, ...storeFile(b, {}), addedAt: new Date().toISOString(), addedBy: req.user.name };
      const old = b.type === 'guide' ? standard().filter(x => x.type === 'guide') : []; // one guide at a time
      repo.kvSet(STANDARD, [...standard().filter(x => !old.includes(x)), f]);
      old.forEach(dropUnused);
      return f;
    }),
  );
  app.delete(
    '/api/standard-documents/:fileId',
    tx(req => {
      adminOnly(req);
      const f = standard().find(x => String(x.fileId) === req.params.fileId) || fail(404, 'not found');
      repo.kvSet(
        STANDARD,
        standard().filter(x => x.fileId !== f.fileId),
      );
      dropUnused(f);
      return { ok: true };
    }),
  );
}

// Tenants who were given it can still open it
const dropUnused = f => {
  if (!repo.all('tenancies').some(t => (t.detail?.files || []).some(x => x.fileId === f.fileId)))
    db.prepare('DELETE FROM files WHERE id = ?').run(f.fileId);
};
