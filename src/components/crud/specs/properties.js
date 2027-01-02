import { COUNTRIES, PROPERTY_TYPES } from '../../../../shared/tenancy';
import { addr } from '../../../lib/api';
import { day, f, req } from '../fields';

const LEVELS = [
  ['MANAGED_AND_RENT_COLLECTION', 'Fully managed'],
  ['LET', 'Let only'],
  ['RENT_COLLECTION', 'Rent collection'],
];

export const propertiesSpec = {
  noun: 'property',
  name: r => addr(r.address),
  note: 'Its certificates, documents, applications and utility moves are deleted too.',
  fields: r => [
    f('address1', 'Address line 1', 'text', req),
    f('address2', 'Address line 2'),
    f('city', 'Town or city', 'text', req),
    f('postcode', 'Postcode', 'text', req),
    f('country', 'UK country', 'select', { ...req, options: COUNTRIES.map(x => [x, x]) }),
    f('type', 'Property type', 'select', {
      options: [['', 'Not set'], ...PROPERTY_TYPES.map(x => [x, x[0].toUpperCase() + x.slice(1)])],
    }),
    f('typeOther', 'What kind of property?', 'text', { show: v => v.type === 'other' }),
    f('serviceLevel', 'Service level', 'select', { ...req, options: LEVELS }),
    f('landlordIds', 'Landlords', 'checklist', { from: 'landlords' }),
    f('bedrooms', 'Bedrooms (0 for a studio)', 'number'),
    f('bathrooms', 'Bathrooms', 'number'),
    f('internalArea', 'Floor area (m²)', 'number'),
    f('furnishing', 'Furnishing', 'select', {
      options: [
        ['', 'Not set'],
        ['furnished', 'Furnished'],
        ['part-furnished', 'Part furnished'],
        ['unfurnished', 'Unfurnished'],
      ],
    }),
    f('listingsUrl', 'Link to the property listing', 'url'),
    f('soReference', 'Payment reference for new tenancies (6 to 18 characters)'),
    f('propertyRegistrationNumber', 'Property registration number (P-XXXX-XXXX)'),
    f('propertyRegistrationDate', 'Property registration date', 'date'),
    f('gas', 'Does the property have gas?', 'select', {
      options: [
        ['', 'Not known'],
        ['yes', 'Yes'],
        ['no', 'No'],
      ],
    }),
    f('hasDayNight', 'Separate day and night electricity meters (Economy 7)', 'checkbox'),
    f('billResponsibility', 'Who gets the bills while the property is empty?', 'select', {
      options: [
        ['tenant', 'Not decided'],
        ['landlord', 'Landlord'],
        ['agent', 'Agent'],
      ],
    }),
    f('mpan', 'Electricity MPAN'),
    f('mprn', 'Gas MPRN'),
    f('isHmo', 'This is an HMO', 'checkbox'),
    f('hmoLicenceExpiryDate', 'HMO licence expiry', 'date', { show: v => v.isHmo }),
    ...(r ? [f('archived', 'Archived', 'checkbox')] : []),
  ],
  initial: {
    serviceLevel: 'MANAGED_AND_RENT_COLLECTION',
    landlordIds: [],
    billResponsibility: 'tenant',
    country: 'England',
  },
  read: r => {
    const d = r.detail || {},
      s = d.propertyService || {};
    return {
      ...r.address,
      serviceLevel: r.serviceLevel,
      landlordIds: r.landlordIds || [],
      bedrooms: d.bedrooms >= 0 ? d.bedrooms : '',
      country: r.address.country || 'England',
      type: d.type?.type || '',
      typeOther: d.type?.other || '',
      bathrooms: d.bathrooms ?? '',
      internalArea: d.internalArea ?? '',
      listingsUrl: d.listingsUrl || '',
      soReference: d.soReference || '',
      propertyRegistrationNumber: d.propertyRegistrationNumber || '',
      propertyRegistrationDate: day(d.propertyRegistrationDate),
      gas: s.gasKnown || s.hasGas ? (s.hasGas ? 'yes' : 'no') : '',
      hasDayNight: !!s.hasDayNight,
      furnishing: d.furnishing || '',
      billResponsibility: s.billResponsibility || 'tenant',
      mpan: s.mpan,
      mprn: s.mprn,
      isHmo: d.isHmo,
      hmoLicenceExpiryDate: day(d.hmoLicenceExpiryDate),
      archived: r.archived,
    };
  },
  write: v => ({
    address: {
      address1: v.address1,
      address2: v.address2 || '',
      city: v.city,
      postcode: v.postcode,
      country: v.country,
    },
    serviceLevel: v.serviceLevel,
    landlordIds: v.landlordIds,
    archived: !!v.archived,
    detail: {
      bedrooms: v.bedrooms === '' || v.bedrooms == null ? -1 : +v.bedrooms,
      type: v.type ? { type: v.type, other: (v.type === 'other' && v.typeOther) || null } : null,
      bathrooms: v.bathrooms === '' || v.bathrooms == null ? null : +v.bathrooms,
      internalArea: v.internalArea === '' || v.internalArea == null ? null : +v.internalArea,
      listingsUrl: v.listingsUrl || null,
      soReference: v.soReference || null,
      propertyRegistrationNumber: v.propertyRegistrationNumber || null,
      propertyRegistrationDate: v.propertyRegistrationDate || null,
      furnishing: v.furnishing || null,
      isHmo: !!v.isHmo,
      hmoLicenceExpiryDate: (v.isHmo && v.hmoLicenceExpiryDate) || null,
      propertyService: {
        billResponsibility: v.billResponsibility,
        hasGas: v.gas === 'yes',
        gasKnown: !!v.gas,
        hasDayNight: !!v.hasDayNight,
        mpan: v.mpan || null,
        mprn: v.mprn || null,
      },
    },
  }),
};
