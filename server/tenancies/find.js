// The tenancy (:id) and tenant (:tid) that a request is about
import { repo } from '../core/db.js';
import { fail } from '../core/http.js';

export const tenancyOf = req =>
  (/^\d{1,15}$/.test(req.params.id) && repo.get('tenancies', req.params.id)) || fail(404, 'not found');

export const tenantOf = (req, t) =>
  (t.detail?.tenants || []).find(x => String(x.id) === req.params.tid) || fail(404, 'not found');
