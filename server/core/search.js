// The search box above each list
// What the search box looks through. Every word has to be found somewhere in the record.
const address = a => [a?.address1 ?? a?.line1, a?.address2 ?? a?.line2, a?.city ?? a?.line3, a?.postcode];
const SEARCH = {
  landlords: x => [x.name, x.companyName, x.email, x.phone, ...address(x.address)],
  properties: x => address(x.address),
  tenancies: x => [
    ...address(x.property?.address),
    ...(x.detail?.tenants || []).flatMap(t => [t.contactDetails?.fullname, t.email, t.contactDetails?.phone]),
  ],
  applications: x => [x.applicantName, x.applicantEmail, x.applicantPhoneNumber, ...address(x.propertyAddress)],
  moves: x => [...address(x.propertyAddress), x.type?.replace('-', ' ')],
  referencing: x => [...address(x.address), ...(x.applicants || []).flatMap(a => [a.fullName, a.email, a.phone])],
  agents: x => [x.fullname, x.email, x.job_role],
  certificates: x => [...address(x.address), x.certificateType?.replace(/-/g, ' ')],
  policies: x => [
    ...address(x.propertyAddress || x.address),
    x.uniqueReferenceNumber,
    x.provider,
    x.productDescription,
  ],
  claims: x => [x.address, x.policyReference, x.status, x.notes],
  landlord_requests: x => [x.landlord, x.address, x.status],
  terms: x => [x.landlord, x.address, x.status],
  rent_payments: x => [x.address, x.note],
};
export const matches = (r, q) => {
  const words = String(q)
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  return x => {
    const text = SEARCH[r](x).filter(Boolean).join(' ').toLowerCase();
    return words.every(w => text.includes(w));
  };
};
