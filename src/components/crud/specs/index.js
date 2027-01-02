// One form per resource. To add one: write its spec in this folder and list it in SPECS.
// noun, name(row) for the delete dialog, fields(row|null), read(row) -> form values, write(values, row) -> request body
import { addr } from '../../../lib/api';
import { day } from '../fields';
import { certificatesSpec, documentsSpec, tenancyDocumentsSpec } from './documents';
import { propertiesSpec } from './properties';
import { claimsSpec, landlordRequestsSpec, policiesSpec, productsSpec, rentPaymentsSpec } from './rent';
import { applicationsSpec, movesSpec, referencingSpec } from './services';

export const landlordsSpec = {
  noun: 'landlord',
  name: r => r.name,
  note: 'They are unlinked from their properties and can no longer sign in.',
};

export const tenanciesSpec = {
  noun: 'tenancy',
  name: r => `${addr(r.property.address)}, starting ${day(r.tenancy.startDate)}`,
  note: 'Its utility moves, documents and rent payments are deleted too, and its tenants can no longer see it.',
};

export const termsSpec = {
  noun: 'terms',
  name: r => `the terms with ${r.landlord}`,
};

export const SPECS = {
  landlords: landlordsSpec,
  properties: propertiesSpec,
  tenancies: tenanciesSpec,
  certificates: certificatesSpec,
  documents: documentsSpec,
  applications: applicationsSpec,
  moves: movesSpec,
  policies: policiesSpec,
  claims: claimsSpec,
  landlord_requests: landlordRequestsSpec,
  tenancy_documents: tenancyDocumentsSpec,
  terms: termsSpec,
  rent_payments: rentPaymentsSpec,
  products: productsSpec,
  referencing: referencingSpec,
};
