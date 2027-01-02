// Refuses fields of the wrong type before the rules look at them
import { fail } from '../core/http.js';

// Text fields may arrive as numbers; anything else that isn't text is refused
const TEXT = {
  landlords: ['name', 'email', 'phone', 'companyName'],
  applications: ['applicantName', 'applicantEmail', 'applicantPhoneNumber'],
  agents: ['fullname', 'email', 'job_role'],
  claims: ['notes'],
  terms: ['managementFee', 'text'],
  rent_payments: ['note', 'month'],
  tenancies: ['depositProvider'],
  policies: ['coverStartDate', 'coverEndDate'],
};

export function checkTypes(r, b) {
  const plain = (o, keys, name = k => k) => {
    for (const k of keys)
      if (typeof o[k] === 'number') o[k] = String(o[k]);
      else if (o[k] != null && typeof o[k] !== 'string') fail(400, `${name(k)} must be text`);
  };
  const object = (o, k) => {
    if (o[k] == null) delete o[k];
    else if (typeof o[k] !== 'object' || Array.isArray(o[k])) fail(400, `${k} must be an object`);
    return o[k];
  };
  plain(b, TEXT[r] || []);
  const a = object(b, 'address'),
    d = object(b, 'detail');
  if (a) plain(a, Object.keys(a));
  if (d)
    for (const k of ['contactDetails', 'bankAccount', 'propertyService', 'section48Address']) {
      const x = object(d, k);
      if (x && k === 'bankAccount') plain(x, ['accountName', 'accountNumber', 'accountSortCode']);
      if (x && k === 'section48Address') plain(x, Object.keys(x));
    }
  if (d)
    plain(d, [
      'listingsUrl',
      'soReference',
      'propertyRegistrationNumber',
      'furnishing',
      'registrationId',
      'rentSmartWalesLicenseNumber',
      'dateOfBirth',
      'companyJobTitle',
    ]);
  return b;
}
