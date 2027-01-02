import { useState } from 'react';
import { follow, joinName } from '../../../shared/tenancy';
import { Button, FormField } from '../../components/ui';
import { api, TITLES } from '../../lib/api';

export const f = (name, label, type, extra) => ({ name, label, type, ...extra }),
  req = { required: true };
const address = (p, title) => [
  f(p + 'line1', `${title}: address line 1`),
  f(p + 'line2', 'Address line 2'),
  f(p + 'line3', 'Town or city'),
  f(p + 'postcode', 'Postcode'),
];
const FIELDS = [
  f('title', 'Title', 'select', { options: [['', '–'], ...TITLES.map(x => [x, x])] }),
  f('forename', 'First name', 'text', req),
  f('middlename', 'Middle name(s) (optional)'),
  f('surname', 'Last name', 'text', req),
  f('salutation', 'Preferred greeting: Dear …'),
  f('fullname', 'Full name (displayed on contracts)', 'text', req),
  f('email', 'Email address (used to sign in)', 'email', req),
  f('phone', 'Phone number (optional)'),
];
const EXTRA = [
  [
    'hasPayer',
    "Someone else pays the deposit on the tenant's behalf",
    [
      f('payerName', 'Their name', 'text', req),
      f('payerEmail', 'Their email', 'email'),
      f('payerPhone', 'Their phone'),
      f('payerAddress', 'Their address'),
    ],
  ],
  [
    'hasForwarding',
    'Add a forwarding address and contact details',
    [
      ...address('f_', 'Forwarding address'),
      f('f_email', 'Email', 'email'),
      f('f_phone', 'Phone'),
      f('f_nextOfKin', 'Next of kin'),
    ],
  ],
  ['hasAddress', "Add the tenant's current address", address('a_', 'Current address')],
];
const part = (v, p) =>
    Object.fromEntries(
      Object.entries(v)
        .filter(([k]) => k.startsWith(p))
        .map(([k, x]) => [k.slice(p.length), x]),
    ),
  spread = (o, p) => Object.fromEntries(Object.entries(o || {}).map(([k, x]) => [p + k, x ?? '']));

export function TenantForm({ t, x, onDone }) {
  const c = x?.contactDetails || {},
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
  const [v, setV] = useState({
    title: c.title || '',
    forename: c.forename || '',
    middlename: c.middlename || '',
    surname: c.surname || '',
    salutation: c.salutation || '',
    fullname: c.fullname || '',
    email: x?.email || '',
    phone: c.phone || '',
    referencingRequired: x?.referencing?.required !== false,
    needsGuarantor: !!x?.needsGuarantor,
    hasPayer: !!x?.payer,
    payerName: x?.payer?.name,
    payerEmail: x?.payer?.email,
    payerPhone: x?.payer?.phone,
    payerAddress: x?.payer?.address,
    hasForwarding: !!x?.forwarding,
    ...spread(x?.forwarding, 'f_'),
    hasAddress: !!c.address?.line1,
    ...spread(c.address, 'a_'),
  });
  // the full name and greeting follow the name fields until someone changes them
  const set = (k, y) =>
    setV(o => {
      const n = { ...o, [k]: y };
      if (['forename', 'middlename', 'surname'].includes(k)) {
        n.fullname = follow(
          o.fullname,
          joinName(o.forename, o.middlename, o.surname),
          joinName(n.forename, n.middlename, n.surname),
        );
        n.salutation = follow(
          o.salutation,
          joinName(o.forename, o.middlename, o.surname),
          joinName(n.forename, n.middlename, n.surname),
        );
      }
      return n;
    });
  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    const body = {
      ...Object.fromEntries(FIELDS.map(({ name }) => [name, v[name] || ''])),
      referencingRequired: v.referencingRequired,
      needsGuarantor: v.needsGuarantor,
      payer: v.hasPayer
        ? { name: v.payerName, email: v.payerEmail, phone: v.payerPhone, address: v.payerAddress }
        : null,
      forwarding: v.hasForwarding ? part(v, 'f_') : null,
      address: v.hasAddress ? part(v, 'a_') : null,
    };
    try {
      onDone(await api(`/tenancies/${t.id}/tenants${x ? `/${x.id}` : ''}`, { method: x ? 'PUT' : 'POST', body }));
    } catch (z) {
      setErr(z.message);
      setBusy(false);
    }
  };
  const show = list => (
      <div className="form-grid">
        {list.map(y => (
          <FormField key={y.name} f={y} value={v[y.name]} set={z => set(y.name, z)} />
        ))}
      </div>
    ),
    box = (k, label) => <FormField f={f(k, label, 'checkbox')} value={v[k]} set={z => set(k, z)} />;
  return (
    <form className="form" onSubmit={submit}>
      {show(FIELDS)}
      {EXTRA.map(([k, label, list]) => (
        <div key={k}>
          {box(k, label)}
          {v[k] &&
            show(
              k === 'hasAddress' && !v.referencingRequired
                ? list.map(y => ({ ...y, required: y.name !== 'a_line2' }))
                : list,
            )}
        </div>
      ))}
      <FormField
        f={f('referencingRequired', 'Ask this tenant to fill in the reference form', 'checkbox')}
        value={v.referencingRequired}
        set={z => setV(o => ({ ...o, referencingRequired: z, hasAddress: o.hasAddress || !z }))}
      />
      {box('needsGuarantor', 'Needs a guarantor')}
      {!x && <p className="muted">Nothing is emailed yet. Use “Contact tenants” on the tenancy page.</p>}
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : x ? 'Update tenant' : 'Add tenant'}
      </Button>
    </form>
  );
}
