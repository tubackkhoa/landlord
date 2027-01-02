// The agent's API for every resource: lists with search and filters, one record, create, update, delete, and documents
import { AML_STATUS } from '../../shared/tenancy.js';
import { repo } from '../core/db.js';
import { shortAddress, today } from '../core/format.js';
import { fail, tx } from '../core/http.js';
import { checkBody, checkId, oneOf, validDate } from '../core/validate.js';
import { agentOf } from '../tenancies/build.js';
import { currentTenancyIds, isEndingSoon, withOccupancy, withPolicyStatus } from '../tenancies/lifecycle.js';
import { sendFile } from './files.js';
import { filterOf } from './filters.js';
import { check, create, remove, update } from './index.js';
import { addDocument, editDocument, removeDocument } from './property-documents.js';
import { addTenancyDocument, removeTenancyDocument } from './tenancy-documents.js';

// Facts that depend on today's date are worked out when a record is read
const SHOW = { properties: withOccupancy, policies: withPolicyStatus };

export const VIEWS = {
  tenancies: {
    open: () => t => t.tenancy.stage !== 6,
    current: () => {
      const ids = currentTenancyIds();
      return t => ids.has(t.id);
    },
    ending: () => isEndingSoon,
  },
}; // ?view=

export const inUse = () => {
  const archived = new Set(
    repo
      .all('properties')
      .filter(p => p.archived)
      .map(p => p.id),
  );
  return x => !archived.has(x.propertyId);
};
const ALWAYS = { certificates: inUse };

export function crudRoutes(app) {
  // small id + label lists for pickers
  app.get('/api/options/properties', (req, res) =>
    res.json(
      repo
        .all('properties')
        .map(p => ({ id: p.id, label: shortAddress(p), archived: !!p.archived }))
        .sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true })),
    ),
  );
  app.get('/api/options/landlords', (req, res) =>
    res.json(
      repo
        .all('landlords')
        .map(l => ({ id: l.id, label: `${l.name} (${l.email})` }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ),
  );
  app.get('/api/options/agents', (req, res) =>
    res.json({
      me: agentOf(req.user)?.id ?? null,
      agents: repo
        .all('agents')
        .filter(a => a.email)
        .map(a => ({ id: a.id, label: a.fullname.replace(/\s+/g, ' ') })),
    }),
  );
  app.get('/api/options/policies', (req, res) =>
    res.json(
      repo.all('policies').map(x => ({
        id: x.id,
        label: `${x.uniqueReferenceNumber} · ${Object.values(x.propertyAddress || x.address || {})
          .filter(Boolean)
          .join(', ')}`,
      })),
    ),
  );

  // Money laundering checks are done elsewhere; this records the result, with its history
  app.post(
    '/api/landlords/:id/aml',
    tx((req, ctx) => {
      const l = repo.get('landlords', checkId(req.params.id)) || fail(404, 'not found'),
        b = checkBody(req.body),
        date = validDate(b.date, 'Date')?.slice(0, 10) || today(),
        text = typeof b.note === 'string' ? b.note.trim().slice(0, 1000) : '';
      oneOf(b.status, Object.keys(AML_STATUS), 'AML status');
      const entry = { status: b.status, date, note: text, by: ctx.user?.name || 'Agent', at: new Date().toISOString() };
      return repo.update('landlords', l.id, {
        aml: {
          ...l.aml,
          supportsAml: true,
          amlCheck: { ...l.aml?.amlCheck, status: b.status, completedAt: b.status === 'satisfactory' ? date : null },
        },
        detail: { ...l.detail, amlHistory: [...(l.detail?.amlHistory || []), entry] },
      });
    }),
  );
  app.post(
    '/api/properties/:id/documents',
    tx(req => addDocument(req.params.id, req.body)),
  );
  app.put(
    '/api/properties/:id/documents/:fileId',
    tx(req => editDocument(req.params.id, req.params.fileId, checkBody(req.body))),
  );
  app.delete(
    '/api/properties/:id/documents/:fileId',
    tx(req => removeDocument(req.params.id, req.params.fileId)),
  );
  app.post(
    '/api/tenancies/:id/documents',
    tx((req, ctx) => addTenancyDocument(req.params.id, req.body, ctx.user)),
  );
  app.delete(
    '/api/tenancies/:id/documents/:fileId',
    tx(req => removeTenancyDocument(req.params.id, req.params.fileId)),
  );
  app.get('/api/files/:id', (req, res) => {
    sendFile(res, req.params.id);
  });

  app.get('/api/:resource', (req, res) => {
    const { q, limit, offset, sort, view, ...rest } = req.query,
      r = check(req.params.resource),
      show = SHOW[r] || (x => x),
      split = own => Object.fromEntries(Object.entries(rest).filter(([k]) => k.startsWith('f_') === own)),
      where = split(false);
    const chosen = filterOf(r, Object.fromEntries(Object.entries(split(true)).map(([k, v]) => [k.slice(2), v]))),
      base = view ? (VIEWS[r]?.[view] || fail(400, 'unknown view'))() : ALWAYS[r]?.();
    const list = repo.list(r, {
      q,
      limit,
      offset,
      sort,
      where,
      filter: base && chosen ? x => base(x) && chosen(x) : base || chosen,
    });
    res.json({ ...list, results: list.results.map(show) });
  });
  app.get('/api/:resource/:id', (req, res) => {
    const r = check(req.params.resource),
      row = repo.get(r, checkId(req.params.id)) || fail(404, 'not found');
    res.json(SHOW[r]?.(row) ?? row);
  });
  app.post(
    '/api/:resource',
    tx((req, ctx) => create(req.params.resource, req.body, ctx)),
  );
  app.put(
    '/api/:resource/:id',
    tx((req, ctx) => update(req.params.resource, req.params.id, req.body, ctx)),
  );
  app.delete(
    '/api/:resource/:id',
    tx((req, ctx) => remove(req.params.resource, req.params.id, ctx)),
  );
}
