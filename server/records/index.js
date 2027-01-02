// Create, update and delete for every resource. The rules of each one (validation, the document shape the pages read, and
// what else has to change with it) are in rules/. To add a resource: RESOURCES and SEARCH in core/, a file in rules/, a line in rulesOf.
import { repo } from '../core/db.js';
import { fail } from '../core/http.js';
import { RESOURCES } from '../core/schema.js';
import { checkBody, checkId } from '../core/validate.js';
import { save } from './lookups.js';
import { agentsRules } from './rules/agents.js';
import { applicationsRules } from './rules/applications.js';
import { certificatesRules } from './rules/certificates.js';
import { landlordsRules } from './rules/landlords.js';
import { movesRules } from './rules/moves.js';
import { propertiesRules } from './rules/properties.js';
import { referencingRules } from './rules/referencing.js';
import { rentPaymentsRules } from './rules/rent-payments.js';
import { claimsRules, landlordRequestsRules, policiesRules } from './rules/rent-protection.js';
import { tenanciesRules } from './rules/tenancies.js';
import { termsRules } from './rules/terms.js';
import { checkTypes } from './types.js';

// Each builder: (body, previous record | null, ctx) -> full record. Hooks run in the same transaction.
// A function, because some rules import this file too (creating a property also creates its certificates).
const rulesOf = r =>
  ({
    landlords: landlordsRules,
    properties: propertiesRules,
    tenancies: tenanciesRules,
    certificates: certificatesRules,
    applications: applicationsRules,
    moves: movesRules,
    policies: policiesRules,
    claims: claimsRules,
    landlord_requests: landlordRequestsRules,
    agents: agentsRules,
    referencing: referencingRules,
    terms: termsRules,
    rent_payments: rentPaymentsRules,
  })[r];

export const check = r => {
  if (!RESOURCES.includes(r)) fail(404, 'unknown resource ' + r);
  return r;
};

export function create(r, body, ctx = {}) {
  check(r);
  const { id: wanted, ...b } = checkBody(body);
  if (wanted != null && repo.get(r, checkId(wanted))) fail(409, `${r} ${wanted} already exists`);
  const n = { ...rulesOf(r).build(checkTypes(r, b), null, ctx), id: wanted != null ? +wanted : repo.nextId(r) };
  if (r === 'tenancies') {
    n.tenancy.id = n.id;
    n.detail.main.id = n.id;
  }
  repo.create(r, n);
  rulesOf(r).after?.(n, null, ctx);
  return repo.get(r, n.id);
}

export function update(r, id, body, ctx = {}) {
  const prev = repo.get(check(r), checkId(id));
  if (!prev) fail(404, 'not found');
  const { id: _, ...b } = checkBody(body);
  const n = { ...rulesOf(r).build(checkTypes(r, b), prev, ctx), id: prev.id };
  save(r, prev.id, n);
  rulesOf(r).after?.(n, prev, ctx);
  return repo.get(r, prev.id);
}

export function remove(r, id, ctx = {}) {
  const row = repo.get(check(r), checkId(id));
  if (!row) fail(404, 'not found');
  rulesOf(r).remove?.(row, ctx);
  repo.remove(r, row.id);
  return { ok: true };
}
