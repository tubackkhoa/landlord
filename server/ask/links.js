// Turns the references in an answer into links
import { repo } from '../core/db.js';
import { KIND } from './tools.js';

const join = (...a) => a.filter(Boolean).join(', '),
  place = a => join(a?.address1 ?? a?.line1, a?.postcode);
const LABEL = {
  tenancy: t =>
    [join(...(t.detail?.tenants || []).map(x => x.contactDetails?.fullname)), place(t.property.address)]
      .filter(Boolean)
      .join(' at '),
  property: p => place(p.address),
  landlord: l => l.name,
  application: a => a.applicantName,
};
const PAGE = {
  tenancy: x => `tenancy/${x.id}/overview`,
  property: x => `agent_manage_property/${x.id}/overview`,
  landlord: x => `landlords/${x.id}`,
  application: x => `agent_manage_property/${x.propertyId}/applications`,
};

export function refsIn(answer) {
  const out = {};
  for (const [, kind, id] of answer.matchAll(/\[\[(\w+):(\d+)\]\]/g)) {
    const x = Object.hasOwn(KIND, kind) && repo.get(KIND[kind], id);
    if (x) out[`${kind}:${id}`] = { label: LABEL[kind](x) || `${kind} ${id}`, page: PAGE[kind](x) };
  }
  return out;
}
