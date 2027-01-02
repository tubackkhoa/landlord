// See ../index.js for what build, after and remove do
import { COUNTRIES, goodReference, PROPERTY_TYPES } from '../../../shared/tenancy.js';
import { db, repo } from '../../core/db.js';
import { lineAddr, shortAddress } from '../../core/format.js';
import { fail } from '../../core/http.js';
import { need, oneOf, validDate } from '../../core/validate.js';
import { create } from '../index.js';
import { linkProperty } from '../links.js';
import { company, idList, save, SERVICE_LEVELS, where } from '../lookups.js';

export const propertiesRules = {
  build(b, prev) {
    const address = {
      address1: '',
      address2: '',
      city: '',
      postcode: '',
      country: 'England',
      ...prev?.address,
      ...b.address,
    };
    need(address, { address1: 'Address line 1', city: 'Town or city', postcode: 'Postcode' });
    const n = {
      archived: false,
      serviceLevel: 'LET',
      licence: null,
      policies: [],
      ...prev,
      ...b,
      address,
      landlordIds: b.landlordIds ? idList(b.landlordIds, 'landlords', 'Landlords') : prev?.landlordIds || [],
      tenancyIds: prev?.tenancyIds || [],
      currentTenancies: prev?.currentTenancies || [],
    }; // derived from tenancies
    oneOf(n.serviceLevel, SERVICE_LEVELS, 'Service level');
    if (b.address?.country && !COUNTRIES.includes(b.address.country) && b.address.country !== prev?.address.country)
      fail(400, 'Choose the country');
    const x = b.detail || {};
    if (x.type != null && !PROPERTY_TYPES.includes(x.type?.type)) fail(400, 'Choose the property type');
    if (x.listingsUrl && !/^https?:\/\/\S+$/.test(x.listingsUrl))
      fail(400, 'The listing link must start with https://');
    if (x.propertyRegistrationNumber && !/^P-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(x.propertyRegistrationNumber))
      fail(400, 'Registration number: use the format P-XXXX-XXXX');
    validDate(x.propertyRegistrationDate, 'Registration date');
    if (x.soReference && x.soReference !== prev?.detail?.soReference && !goodReference(x.soReference))
      fail(400, 'Payment reference: 6 to 18 letters, numbers, spaces or - . & /, and not all the same');
    for (const [k, label] of [
      ['bathrooms', 'Bathrooms'],
      ['internalArea', 'Floor area'],
    ])
      if (x[k] != null && x[k] !== '' && !(+x[k] >= 0)) fail(400, `${label} must be a number`);
    n.detail = {
      files: [],
      bedrooms: -1,
      furnishing: null,
      isHmo: false,
      facilities: [],
      propertyRegistrationStatus: 'window_not_open',
      companyId: company().id,
      ...prev?.detail,
      ...b.detail,
      ...address,
      propertyService: {
        mpan: null,
        mprn: null,
        billResponsibility: 'tenant',
        ...prev?.detail?.propertyService,
        ...b.detail?.propertyService,
      },
      managementServiceLevel: n.serviceLevel,
      archived: n.archived,
    };
    return n;
  },
  after(n, prev) {
    n.detail.id = n.id;
    save('properties', n.id, { detail: n.detail });
    for (const id of n.landlordIds) linkProperty(id, n.id, true);
    for (const id of prev?.landlordIds || []) if (!n.landlordIds.includes(id)) linkProperty(id, n.id, false);
    if (!prev)
      for (const certificateType of ['eicr-certificate', 'epc-certificate'])
        create('certificates', { propertyId: n.id, certificateType });
    if (prev && (JSON.stringify(prev.address) !== JSON.stringify(n.address) || prev.archived !== n.archived)) {
      // records that hold a copy of the address
      const a = lineAddr(n.address);
      for (const t of where('tenancies', t => t.property.id === n.id))
        save('tenancies', t.id, {
          property: { ...t.property, address: { ...n.address }, archived: n.archived },
          ...(t.detail?.main && { detail: { ...t.detail, main: { ...t.detail.main, address: a } } }),
        });
      for (const c of where('certificates', c => c.propertyId === n.id))
        save('certificates', c.id, { address: { ...n.address } });
      for (const r of ['moves', 'applications'])
        for (const x of where(r, x => +x.propertyId === n.id)) save(r, x.id, { propertyAddress: a });
      for (const x of where('policies', x => x.propertyId === n.id))
        save('policies', x.id, { propertyAddress: a, address: a, propertyArchived: n.archived });
      for (const r of ['claims', 'landlord_requests', 'terms', 'rent_payments'])
        for (const x of where(r, x => x.propertyId === n.id)) save(r, x.id, { address: shortAddress(n) });
    }
  },
  remove(p) {
    const t = where('tenancies', t => t.property.id === p.id).length;
    if (t)
      fail(
        409,
        `This property has ${t} ${t === 1 ? 'tenancy' : 'tenancies'}. Delete them first, or archive the property.`,
      );
    if (where('policies', x => x.propertyId === p.id && x.policyStatus === 'approved').length)
      fail(409, 'This property has an active rent protection policy. Cancel it first, or archive the property.');
    for (const id of p.landlordIds || []) linkProperty(id, p.id, false);
    for (const f of p.detail?.files || [])
      db.prepare('DELETE FROM files WHERE id = ? AND property_id = ?').run(+f.fileId || 0, p.id);
    for (const r of ['certificates', 'moves', 'applications', 'claims', 'landlord_requests', 'terms', 'policies'])
      for (const x of where(r, x => +x.propertyId === p.id)) repo.remove(r, x.id);
  },
};
