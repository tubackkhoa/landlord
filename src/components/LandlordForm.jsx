// The landlord form, for adding (page) and editing (dialog)
import { useState } from 'react';
import { follow, joinName } from '../../shared/tenancy';
import { api, TITLES, useApi } from '../lib/api';
import { Button, FormField } from './ui';

const f = (name, label, type, extra) => ({ name, label, type, ...extra }),
  req = { required: true };
const home = p => [
  f(p + 'address1', 'Address line 1'),
  f(p + 'address2', 'Address line 2'),
  f(p + 'city', 'Town or city'),
  f(p + 'postcode', 'Postcode'),
];
const SECTIONS = [
  [
    'Landlord details',
    [
      f('isCompany', 'The landlord is a company', 'checkbox', { wide: true }),
      f('companyName', 'Company name', 'text', { ...req, show: v => v.isCompany }),
      f('companyJobTitle', 'Job title of the contact person (optional)', 'text', { show: v => v.isCompany }),
      f('title', 'Title', 'select', { options: [['', 'Choose…'], ...TITLES.map(x => [x, x])] }),
      f('forename', 'First name', 'text', req),
      f('middlename', 'Middle name(s) (optional)'),
      f('surname', 'Last name', 'text', req),
      f('salutation', 'Preferred email greeting'),
      f('fullname', 'Full name (displayed on contracts)', 'text', req),
      f('phone', 'Phone (optional)'),
      f('email', 'Email (used to sign in)', 'email', req),
      f('dateOfBirth', 'Date of birth (optional)', 'date'),
    ],
  ],
  ["Landlord's address", [f('country', 'Country'), ...home('')]],
  [
    'Address for notices in England or Wales (section 48)',
    [
      f('hasS48', 'Use a different address for notices', 'checkbox', { wide: true }),
      ...home('s_').map(x => ({
        ...x,
        required: x.name === 's_address1' || x.name === 's_postcode',
        show: v => v.hasS48,
      })),
    ],
  ],
  [
    'Bank details',
    [
      f('accountName', 'Account name (optional)'),
      f('accountNumber', 'Account number (optional)'),
      f('accountSortCode', 'Sort code (optional)'),
      f('isJointAccount', 'Is this a joint account?', 'select', {
        options: [
          ['', 'Not known'],
          ['yes', 'Yes'],
          ['no', 'No'],
        ],
      }),
    ],
  ],
  [
    'Registration and signing',
    [
      f('registrationId', 'Landlord registration number (optional)'),
      f('rentSmartWalesLicenseNumber', 'Landlord licence number (optional)'),
      f('signForLandlord', 'The agent signs agreements for this landlord', 'checkbox', { wide: true }),
    ],
  ],
  ['Properties', [f('propertyIds', 'Properties', 'checklist', { wide: true })]],
];
const NOTES = {
  'Bank details': 'Shown to tenants in let only agreements. In managed tenancies they see your agency’s bank details.',
};

const auto = v => joinName(v.forename, v.middlename, v.surname),
  greeting = v => joinName(v.title, v.surname);

function valuesOf(l) {
  const d = l.detail || {},
    c = d.contactDetails || {},
    b = d.bankAccount || {},
    s = d.section48Address,
    text = o => Object.fromEntries(Object.entries(o || {}).map(([k, x]) => [k, x ?? '']));
  return {
    ...text(l.address),
    isCompany: !!l.companyName,
    companyName: l.companyName || '',
    companyJobTitle: d.companyJobTitle || '',
    title: c.title || '',
    forename: c.forename ?? l.name,
    middlename: c.middlename || '',
    surname: c.surname || '',
    salutation: c.salutation || '',
    fullname: l.name,
    phone: l.phone || c.phone || '',
    email: l.email,
    dateOfBirth: (d.dateOfBirth || '').slice(0, 10),
    hasS48: !!s?.address1,
    ...Object.fromEntries(Object.entries(text(s)).map(([k, x]) => ['s_' + k, x])),
    accountName: b.accountName || '',
    accountNumber: b.accountNumber || '',
    accountSortCode: b.accountSortCode || '',
    isJointAccount: b.isJointAccount == null ? '' : b.isJointAccount ? 'yes' : 'no',
    registrationId: d.registrationId || '',
    rentSmartWalesLicenseNumber: d.rentSmartWalesLicenseNumber || '',
    signForLandlord: !!d.signForLandlord,
    propertyIds: l.propertyIds || [],
  };
}
const place = (v, p) =>
  Object.fromEntries(['address1', 'address2', 'city', 'postcode'].map(k => [k, (v[p + k] || '').trim()]));
const bodyOf = v => ({
  name: v.fullname.trim(),
  email: v.email,
  phone: v.phone || '',
  companyName: (v.isCompany && v.companyName.trim()) || null,
  address: { ...place(v, ''), country: v.country || null },
  propertyIds: v.propertyIds || [],
  detail: {
    contactDetails: {
      title: v.title || '',
      forename: v.forename,
      middlename: v.middlename || '',
      surname: v.surname,
      salutation: v.salutation || '',
    },
    companyJobTitle: (v.isCompany && v.companyJobTitle) || null,
    dateOfBirth: v.dateOfBirth || null,
    section48Address: v.hasS48 ? place(v, 's_') : {},
    bankAccount: {
      accountName: v.accountName || '',
      accountNumber: v.accountNumber || '',
      accountSortCode: v.accountSortCode || '',
      isJointAccount: v.isJointAccount ? v.isJointAccount === 'yes' : null,
    },
    registrationId: v.registrationId || null,
    rentSmartWalesLicenseNumber: v.rentSmartWalesLicenseNumber || null,
    signForLandlord: !!v.signForLandlord,
  },
});

export function LandlordForm({ landlord, onSaved, children }) {
  const { data: props } = useApi('/options/properties'),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
  const [v, setV] = useState(() => (landlord ? valuesOf(landlord) : { country: 'United Kingdom', propertyIds: [] }));
  // the full name and greeting fill themselves in from the name fields, until they are changed by hand
  const set = (k, x) =>
    setV(o => {
      const n = { ...o, [k]: x };
      if (['title', 'forename', 'middlename', 'surname'].includes(k)) {
        n.fullname = follow(o.fullname, auto(o), auto(n));
        n.salutation = follow(o.salutation, greeting(o), greeting(n));
      }
      return n;
    });
  const submit = async e => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await onSaved(
        await api(landlord ? `/landlords/${landlord.id}` : '/landlords', {
          method: landlord ? 'PUT' : 'POST',
          body: bodyOf(v),
        }),
      );
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  return (
    <form className="form" onSubmit={submit}>
      <div className="form-grid">
        {SECTIONS.map(([title, fields]) => [
          <h3 key={title}>{title}</h3>,
          NOTES[title] && (
            <p key={title + 'n'} className="muted wide" style={{ margin: 0 }}>
              {NOTES[title]}
            </p>
          ),
          ...fields
            .filter(x => !x.show || x.show(v))
            .map(x => {
              const y = x.name === 'propertyIds' ? { ...x, options: (props || []).map(p => [p.id, p.label]) } : x;
              return (
                <div key={x.name} className={x.wide ? 'wide' : ''}>
                  <FormField f={y} value={v[x.name]} set={z => set(x.name, z)} />
                </div>
              );
            }),
        ])}
      </div>
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      <div className="actions">
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : landlord ? 'Save changes' : 'Save landlord'}
        </Button>
        {children}
      </div>
    </form>
  );
}
