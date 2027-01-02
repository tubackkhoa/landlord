// Terms of Business: the form, and how they read. The landlord sees the same text in the landlord hub.
import { useState } from 'react';
import { CERTIFICATES, FEE_FREQUENCY, FEE_TYPES, feeText, LETTING_RIGHTS, termsLines } from '../../shared/tenancy';
import { api, SERVICE_LEVEL, useApi } from '../lib/api';
import { ClauseList } from './ClauseList';
import { Button, Field, FormField } from './ui';

export function TermsView({ x }) {
  const d = x.details || {},
    list = (title, rows) =>
      rows?.length > 0 && (
        <>
          <h3>{title}</h3>
          <ul className="terms-list">
            {rows.map((c, i) => (
              <li key={i}>
                {c.title && <b>{c.title}: </b>}
                {c.description}
              </li>
            ))}
          </ul>
        </>
      );
  return (
    <>
      <Field label="Property">{x.address}</Field>
      <Field label="Service level">{SERVICE_LEVEL[x.serviceLevel]}</Field>
      {termsLines(x).map(([label, value]) => (
        <Field key={label} label={label}>
          {value}
        </Field>
      ))}
      {list('Additional services', d.services)}
      <h3>Terms</h3>
      <p className="long-text">{x.text}</p>
      {list('Additional clauses', d.clauses)}
    </>
  );
}

const f = (name, label, type, extra) => ({ name, label, type, ...extra }),
  req = { required: true },
  same = a => a.map(x => [x, x]),
  both = o => Object.entries(o);
const FEES = [['none', 'There is no management fee'], ...both(FEE_TYPES), ['text', 'Something else (write it)']];
const SECTIONS = [
  [
    'Service level and fees',
    [
      f('landlordId', 'Landlord', 'select', req),
      f('propertyId', 'Property', 'select', req),
      f('serviceLevel', 'Service level', 'select', {
        ...req,
        options: [
          ['MANAGED_AND_RENT_COLLECTION', 'Fully managed'],
          ['RENT_COLLECTION', 'Let only with rent collection'],
          ['LET', 'Let only'],
          ['INTRODUCTION', 'Introductory only'],
        ],
      }),
      f('feeType', 'Management fee', 'select', { ...req, options: FEES }),
      f('feeAmount', 'Management fee amount, including VAT', 'number', { ...req, show: v => FEE_TYPES[v.feeType] }),
      f('managementFee', 'Management fee, in words', 'text', { ...req, show: v => v.feeType === 'text' }),
      f('feeFrequency', 'How often is it paid?', 'select', {
        ...req,
        options: same(FEE_FREQUENCY),
        show: v => v.feeType !== 'none',
      }),
      f('setupType', 'Set-up fee', 'select', { options: [['', 'There is no set-up fee'], ...both(FEE_TYPES)] }),
      f('setupAmount', 'Set-up fee amount, including VAT', 'number', { ...req, show: v => v.setupType }),
      f('setupFrequency', 'How often is the set-up fee paid?', 'select', {
        ...req,
        options: same(FEE_FREQUENCY),
        show: v => v.setupType,
      }),
    ],
  ],
  [
    'Contract details',
    [
      f('initialRent', 'Initial rent a month (£, optional)', 'number'),
      f('deposit', 'Security deposit (£, optional)', 'number'),
      f('vacantFrom', 'The property is empty from (optional)', 'date'),
      f('readyFrom', 'Ready for new tenants from (optional)', 'date'),
      f('lettingRights', 'Sole or multi agency?', 'select', { options: [['', 'Not set'], ...both(LETTING_RIGHTS)] }),
      f('rentProtection', 'Does the landlord want rent and legal protection?', 'select', {
        options: [
          ['', 'Not asked yet'],
          ['yes', 'Yes'],
          ['no', 'No'],
        ],
      }),
    ],
  ],
  [
    'Safety certificates: who arranges them?',
    both(CERTIFICATES).map(([k, label]) =>
      f(k, label, 'select', {
        options: [
          ['', 'Not in these terms'],
          ['agent', 'The agent'],
          ['landlord', 'The landlord'],
        ],
      }),
    ),
  ],
];

function valuesOf(x) {
  const d = x.details || {};
  return {
    ...x,
    feeType: d.fee?.type || (x.managementFee === 'None' ? 'none' : 'text'),
    feeAmount: d.fee?.amount ?? '',
    setupType: d.setup?.type || '',
    setupAmount: d.setup?.amount ?? '',
    setupFrequency: d.setup?.frequency || 'One-off',
    initialRent: d.initialRent ?? '',
    deposit: d.deposit ?? '',
    vacantFrom: d.vacantFrom || '',
    readyFrom: d.readyFrom || '',
    lettingRights: d.lettingRights || '',
    rentProtection: d.rentProtection == null ? '' : d.rentProtection ? 'yes' : 'no',
    eicr: d.eicr || '',
    epc: d.epc || '',
    gas: d.gas || '',
    services: d.services || [],
    clauses: d.clauses || [],
  };
}
const some = o => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== '' && x != null));

function bodyOf(v) {
  const fee = FEE_TYPES[v.feeType] ? { type: v.feeType, amount: +v.feeAmount } : null;
  return {
    landlordId: +v.landlordId,
    propertyId: +v.propertyId,
    serviceLevel: v.serviceLevel,
    managementFee: v.feeType === 'none' ? 'None' : fee ? feeText(fee) : v.managementFee || '',
    feeFrequency: v.feeFrequency,
    text: v.text || '',
    details: some({
      fee,
      setup: v.setupType ? { type: v.setupType, amount: +v.setupAmount, frequency: v.setupFrequency } : null,
      initialRent: v.initialRent,
      deposit: v.deposit,
      vacantFrom: v.vacantFrom,
      readyFrom: v.readyFrom,
      lettingRights: v.lettingRights,
      rentProtection: v.rentProtection ? v.rentProtection === 'yes' : null,
      eicr: v.eicr,
      epc: v.epc,
      gas: v.gas,
      services: v.services,
      clauses: v.clauses.filter(c => c.title || c.description),
    }),
  };
}

export function TermsForm({ terms, preset, onSaved }) {
  const { data: L } = useApi('/options/landlords'),
    { data: P } = useApi('/options/properties'),
    { data: all } = useApi('/landlords', { limit: 5000 }),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false),
    [preview, setPreview] = useState(null);
  const [v, setV] = useState(() =>
    valuesOf(
      terms || {
        serviceLevel: 'MANAGED_AND_RENT_COLLECTION',
        feeFrequency: 'Monthly',
        details: { fee: { type: 'percent', amount: '' } },
        ...preset,
      },
    ),
  );
  if (!L || !P || !all) return <p>Loading…</p>;
  const set = (k, x) => setV(o => ({ ...o, [k]: x, ...(k === 'landlordId' && { propertyId: '' }) }));
  // only the properties of the chosen landlord
  const own = all.results.find(l => l.id === +v.landlordId)?.propertyIds || [],
    options = {
      landlordId: L.map(o => [o.id, o.label]),
      propertyId: P.filter(p => own.includes(p.id)).map(o => [o.id, o.label]),
    };
  const save = async () => {
    setErr('');
    setBusy(true);
    try {
      await onSaved(
        await api(terms ? `/terms/${terms.id}` : '/terms', { method: terms ? 'PUT' : 'POST', body: bodyOf(v) }),
      );
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  if (preview)
    return (
      <div>
        <TermsView x={preview} />
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
        <div className="actions">
          <Button disabled={busy} onClick={save}>
            {busy ? 'Saving…' : terms ? 'Save changes' : 'Save terms'}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setPreview(null);
              setErr('');
            }}
          >
            Back to the form
          </Button>
        </div>
      </div>
    );
  return (
    <form
      className="form"
      onSubmit={e => {
        e.preventDefault();
        setPreview({ ...bodyOf(v), address: P.find(p => p.id === +v.propertyId)?.label });
      }}
    >
      <div className="form-grid">
        {SECTIONS.map(([title, fields]) => [
          <h3 key={title}>{title}</h3>,
          ...fields
            .filter(x => !x.show || x.show(v))
            .map(x => (
              <FormField
                key={x.name}
                f={{ ...x, ...(options[x.name] && { options: options[x.name] }) }}
                value={v[x.name]}
                set={y => set(x.name, y)}
              />
            )),
        ])}
      </div>
      {v.landlordId && !own.length && (
        <p className="muted">This landlord has no property yet. Link one on the landlord’s page first.</p>
      )}
      <ClauseList
        label="Additional services"
        help="For example organising renewals, photography or inspections."
        add="Add a service"
        value={v.services}
        set={x => set('services', x)}
      />
      <FormField f={f('text', 'Terms', 'textarea', { ...req, rows: 10 })} value={v.text} set={x => set('text', x)} />
      <ClauseList
        label="Additional clauses"
        help="Agreed with this landlord only."
        add="Add a clause"
        value={v.clauses}
        set={x => set('clauses', x)}
      />
      <Button type="submit">Preview the terms</Button>
    </form>
  );
}
