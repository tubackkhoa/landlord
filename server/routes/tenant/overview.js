// Which tenancy a request is about, its overview, files and the reference form
import { fail } from '../../core/http.js';
import { sendFile } from '../../records/files.js';
import { FILE_TYPES, HOUSING, tenantReferences } from '../../references/form.js';
import { EMPLOYMENT } from '../../tenancies/apply.js';
import { documentsOf } from '../../tenancies/documents.js';
import { tenantState } from '../../tenancies/lifecycle.js';
import { capturedId, ep, ownRow, records, setState } from './state.js';
import { me } from './view.js';

export function overviewRoutes(r) {
  r.use((req, res, next) => {
    const q = req.query.t;
    req.tid = q === undefined ? req.user.id : typeof q === 'string' && /^\d+$/.test(q) ? +q : NaN;
    if (!req.user.tenantIds.includes(req.tid)) return res.status(404).json({ error: 'tenancy not found' });
    next();
  });
  r.get('/me', (req, res) => res.json(me(req)));
  r.get('/broadband', (req, res) => {
    const offers = ep('GET /api/v2/tenant/:n/broadband-offers') || [],
      own = String(capturedId());
    // the captured links carry that tenant's id as a tracking reference
    res.json(offers.map(o => ({ ...o, link: o.link?.replaceAll(own, '') })));
  });
}

export function fileRoutes(r) {
  r.get('/files/:id', (req, res) => {
    if (!records(req).some(t => documentsOf(t).some(f => f.fileId === +req.params.id))) fail(404, 'not found');
    const id = +req.params.id,
      opened = tenantState(req.tid).opened || [];
    if (!opened.includes(id)) setState(req.tid, { opened: [...opened, id] });
    sendFile(res, id);
  });
}

export function referenceFormRoutes(r) {
  r.get('/references/options', (req, res) => res.json({ housing: HOUSING, employment: EMPLOYMENT, files: FILE_TYPES }));
  tenantReferences(r, { row: req => records(req).find(x => ownRow(x, [req.tid])), reply: me });
}
