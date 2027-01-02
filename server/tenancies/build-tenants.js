// The tenants of a tenancy, from the form fields (build.js)
import { db, repo } from '../core/db.js';
import { fail } from '../core/http.js';
import { isEmail } from '../core/validate.js';

export const TENANT_STAGE = { 1: 1, 2: 2, 3: 4, 4: 4, 5: 5, 7: 7, 6: 7 };
const nextTenantId = () =>
  repo.nextId(
    'tenant',
    db
      .prepare(`SELECT max(json_extract(j.value, '$.id')) n FROM tenancies t, json_each(t.data, '$.detail.tenants') j`)
      .get().n || 0,
  );

// Moving back to an earlier stage clears the signatures; moving on keeps when they were made
export const signature = (done, x) => ({ allSigned: done, signedAt: (done && x?.signedAt) || undefined });

export function buildTenants(list, prev, { rent, deposit, holding, stage, stageChanged }) {
  if (!Array.isArray(list)) fail(400, 'Tenants must be a list');
  const emails = new Set();
  const str = v => {
    if (typeof v === 'object') fail(400, 'Tenant details must be text');
    return String(v).trim();
  };
  return list.map((t, i) => {
    if (!t || typeof t !== 'object') fail(400, `Tenant ${i + 1} is not valid`);
    const old =
      t.id != null ? prev.find(x => x.id === +t.id) || fail(400, `Tenant ${t.id} is not on this tenancy`) : null;
    const o = old?.contactDetails || {};
    const forename = str(t.forename ?? o.forename ?? ''),
      surname = str(t.surname ?? o.surname ?? ''),
      email = str(t.email ?? old?.email ?? '');
    if (!forename || !surname) fail(400, `Tenant ${i + 1}: first and last name are required`);
    if (!isEmail(email)) fail(400, `Tenant ${i + 1}: a valid email is required`);
    if (emails.has(email.toLowerCase())) fail(400, `Two tenants have the email ${email}`);
    emails.add(email.toLowerCase());
    const middlename = str(t.middlename ?? o.middlename ?? ''),
      renamed = forename !== o.forename || surname !== o.surname || middlename !== (o.middlename || '');
    const fullname = renamed ? [forename, middlename, surname].filter(Boolean).join(' ') : o.fullname;
    const done = stage === 6 || stage === 7;
    return {
      created: new Date().toISOString(),
      dob: null,
      payment: {},
      state: { status: null, products: [] },
      accountCreated: false,
      referencing: { required: true, product: null, sections: null },
      isStudent: false,
      guarantor: null,
      companyName: null,
      balanceToPay: 0,
      ...old,
      id: old?.id ?? nextTenantId(),
      email,
      rent,
      securityDeposit: deposit,
      holdingDeposit: holding,
      needsGuarantor: t.needsGuarantor != null ? !!t.needsGuarantor : (old?.needsGuarantor ?? false),
      stage: !old || stageChanged ? TENANT_STAGE[stage] : old.stage,
      ...(!old || stageChanged ? signature(done, old) : {}),
      contactDetails: {
        ...o,
        title: t.title ?? o.title ?? '',
        forename,
        middlename,
        surname,
        salutation: renamed ? fullname : o.salutation,
        fullname,
        phone: str(t.phone ?? o.phone ?? ''),
        address: t.address ?? o.address ?? {},
        ...(t.salutation && { salutation: str(t.salutation) }),
        ...(t.fullname && { fullname: str(t.fullname) }),
      },
      ...(t.forwarding !== undefined && { forwarding: t.forwarding }),
      ...(t.payer !== undefined && { payer: t.payer }),
      ...(t.referencingRequired !== undefined && {
        referencing: { ...(old?.referencing || { product: null, sections: null }), required: !!t.referencingRequired },
      }),
    };
  });
}
