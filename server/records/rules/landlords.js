// See ../index.js for what build, after and remove do
import { repo } from '../../core/db.js';
import { lineAddr, splitName, today } from '../../core/format.js';
import { fail } from '../../core/http.js';
import { isEmail, need, validDate } from '../../core/validate.js';
import { linkLandlord } from '../links.js';
import { company, idList, save, where } from '../lookups.js';

export const landlordsRules = {
  build(b, prev) {
    const n = {
      companyName: null,
      phone: '',
      companyId: company().id,
      company: company(),
      amlCheck: null,
      aml: { amlCheck: null, supportsAml: true },
      propertyIds: [],
      ...prev,
      ...b,
    };
    need(n, { name: 'Name', email: 'Email' });
    if (!isEmail(n.email)) fail(400, 'Email is not valid');
    n.name = n.name.trim();
    n.email = n.email.trim();
    if (b.detail) {
      validDate(b.detail.dateOfBirth, 'Date of birth');
      if (b.detail.dateOfBirth > today()) fail(400, 'Date of birth is not valid');
    }
    if ('aml' in b && prev) n.aml = prev.aml; // recorded with its history, see /aml
    n.address = { address1: '', address2: '', city: '', postcode: '', country: null, ...prev?.address, ...b.address };
    n.propertyIds = b.propertyIds ? idList(b.propertyIds, 'properties', 'Properties') : prev?.propertyIds || [];
    const old = prev?.detail || {};
    const c = {
      ...old.contactDetails,
      ...(prev?.name !== n.name && splitName(n.name)),
      ...Object.fromEntries(Object.entries(b.detail?.contactDetails || {}).filter(([, v]) => v != null)),
    };
    n.detail = {
      ...old,
      ...b.detail,
      fullname: n.name,
      email: n.email,
      companyName: n.companyName,
      contactDetails: {
        ...c,
        salutation: c.salutation || n.name,
        fullname: n.name,
        phone: n.phone || '',
        address: { ...old.contactDetails?.address, ...lineAddr(n.address) },
      },
      bankAccount: {
        accountName: '',
        accountNumber: '',
        accountSortCode: '',
        isJointAccount: null,
        ...old.bankAccount,
        ...b.detail?.bankAccount,
      },
    };
    return n;
  },
  after(n, prev) {
    n.detail.id = n.id;
    save('landlords', n.id, { detail: n.detail });
    for (const id of n.propertyIds) linkLandlord(id, n.id, true);
    for (const id of prev?.propertyIds || []) if (!n.propertyIds.includes(id)) linkLandlord(id, n.id, false);
  },
  remove(l) {
    for (const p of where('properties', p => p.landlordIds?.includes(l.id))) linkLandlord(p.id, l.id, false);
    for (const r of ['landlord_requests', 'terms'])
      for (const x of where(r, x => x.landlordId === l.id)) repo.remove(r, x.id);
  },
};
