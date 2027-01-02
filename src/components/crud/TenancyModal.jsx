// The bigger form for a tenancy: its terms, tenants and clauses
import { useState } from 'react';
import {
  DEPOSIT_SCHEMES,
  depositWeeks,
  follow,
  FREQUENCY,
  maxDeposit,
  monthlyRent,
  RENT_DAYS,
  TYPES,
} from '../../../shared/tenancy';
import { api, TITLES, useApi } from '../../lib/api';
import { ClauseList } from '../ClauseList';
import { Button, FormField, Modal } from '../ui';
import { day, f, opts, PROPERTY, req, STAGE_OPTIONS, today } from './fields';

const TENANCY_FIELDS = [
  f('type', 'Tenancy type', 'select', { ...req, options: opts(TYPES) }),
  f('stage', 'Status', 'select', { ...req, options: STAGE_OPTIONS }),
  f('startDate', 'Start date', 'date', req),
  // assured tenancies have no fixed term, so a new one has no end date; "ending" dates are only for tenancies that exist
  f('endDate', 'Contract end date', 'date', { show: (v, row) => v.type === 'AST' || !!row?.tenancy.endDate }),
  f('tenancyEndDate', 'Tenancy end date (only if it is ending)', 'date', { show: (v, row) => !!row }),
  f('rentFrequency', 'How often is rent paid?', 'select', { ...req, options: opts(FREQUENCY) }),
  f('rentAmount', 'Rent each time (£)', 'number', req),
  f('rentDay', 'Rent is paid on', 'select', {
    options: [['', 'The day the tenancy starts'], ...RENT_DAYS.map(x => [x, x])],
    show: v => v.rentFrequency === 'every-calendar-month',
  }),
  f('firstPayment', 'First payment, only if the first period is shorter (£)', 'number'),
  f('firstPaymentDate', 'First rent payment on (empty = the start date)', 'date'),
  f('depositType', 'Kind of deposit', 'select', {
    ...req,
    options: [
      ['TRADITIONAL', 'Traditional deposit'],
      ['ALTERNATIVE', 'Other deposit alternative'],
      ['NONE', 'There is no deposit'],
    ],
  }),
  f('deposit', 'Security deposit (£)', 'number', { show: v => v.depositType !== 'NONE' }),
  f('holdingDeposit', 'Holding deposit already paid (£, optional)', 'number'),
  f('holdingDepositDeadline', 'Holding deposit deadline, if you agreed on more than 15 days', 'date', {
    show: v => +v.holdingDeposit > 0,
  }),
  f('depositProvider', 'Deposit scheme', 'select', { show: v => v.depositType === 'TRADITIONAL' }),
  f('depositHolder', 'Who looks after the deposit?', 'select', {
    options: [
      ['Agent', 'Agent'],
      ['Landlord', 'Landlord'],
    ],
    show: v => v.depositType === 'TRADITIONAL',
  }),
  f('depositRegisteredDate', 'Deposit protected on', 'date', { show: (v, row) => !!row }),
  // assured tenancies carry on instead of being renewed
  f('isRenewal', 'This is a renewal', 'checkbox', {
    show: (v, row) => !!row && (v.type === 'AST' || row.tenancy.isRenewal),
  }),
];
const MORE_FIELDS = [
  f('countersigner', 'Who signs the agreement for the landlord?', 'select', {
    options: [
      ['landlord', 'Landlord'],
      ['agent', 'Agent'],
    ],
  }),
  f('standingOrderReference', 'Payment reference (6 to 18 characters)'),
  f('billsManaged', 'The landlord or agent pays bills', 'checkbox'),
  f('petsAllowed', 'Pets are allowed', 'checkbox'),
  f('billsNote', 'Which bills?', 'text', { show: v => v.billsManaged }),
];
const TENANT_FIELDS = [
  f('title', 'Title', 'select', { options: [['', '–'], ...TITLES.map(x => [x, x])] }),
  f('forename', 'First name', 'text', req),
  f('surname', 'Last name', 'text', req),
];
const perMonth = v => (+v.rentAmount > 0 ? monthlyRent(v.rentAmount, v.rentFrequency) : 0);

// The terms of a saved tenancy as form values
function termsOf(d) {
  const m = d.main || {},
    r = m.rentDetails || {},
    t = m.terms || {},
    known = FREQUENCY[r.paymentFrequency];
  return {
    rentFrequency: known ? r.paymentFrequency : 'every-calendar-month',
    rentAmount: ((known && r.amount?.amount) ?? m.monthlyRentalAmount?.amount ?? 0) / 100,
    rentDay: r.chosen ? r.dayOfMonth : '',
    firstPayment: t.firstPayment ?? '',
    firstPaymentDate: t.firstPaymentDate || '',
    holdingDepositDeadline: t.holdingDepositDeadline || '',
    depositType: d.deposit?.type || 'TRADITIONAL',
    depositHolder: d.deposit?.holder || 'Agent',
    countersigner: t.countersigner || 'landlord',
    standingOrderReference: '',
    billsManaged: !!t.billsManaged,
    billsNote: t.billsNote || '',
    petsAllowed: !!m.petsAllowed,
    clauses: m.additionalClauses || [],
    specialConditions: m.specialConditions || [],
  };
}

export function TenancyModal({ d: { mode, row, preset }, close, done }) {
  const adding = mode !== 'edit',
    tenancy = adding ? null : row;
  const { data: props } = useApi('/options/properties'),
    { data: staff } = useApi(adding ? '/options/agents' : null);
  const [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
  const [v, setV] = useState(() => {
    if (mode !== 'edit')
      return {
        type: 'ASSURED',
        stage: 1,
        startDate: today(),
        depositProvider: 'DPS Custodial',
        deposit: '',
        rentFrequency: 'every-calendar-month',
        depositType: 'TRADITIONAL',
        depositHolder: 'Agent',
        countersigner: '',
        clauses: [],
        specialConditions: [],
        tenants: preset?.type === 'EXTERNAL' ? [] : [{ key: 1 }],
        ...preset,
      };
    const t = row.tenancy,
      d = row.detail || {};
    return {
      propertyId: row.property.id,
      type: t.type,
      stage: t.stage === 4 ? 3 : t.stage,
      startDate: day(t.startDate),
      endDate: day(t.endDate),
      tenancyEndDate: day(t.tenancyEndDate),
      ...termsOf(d),
      deposit: d.deposit?.amount ?? '',
      holdingDeposit: (d.main?.holdingDepositTotalAmount?.amount ?? 0) / 100 || '',
      depositProvider: d.deposit?.provider || '',
      depositRegisteredDate: day(d.deposit?.registeredDate),
      isRenewal: t.isRenewal,
      tenants: (d.tenants || []).map(x => ({
        id: x.id,
        title: x.contactDetails?.title || '',
        forename: x.contactDetails?.forename,
        surname: x.contactDetails?.surname,
        email: x.email,
        phone: x.contactDetails?.phone || '',
        needsGuarantor: x.needsGuarantor,
      })),
    };
  });
  const set = (k, x) =>
    setV(o => ({
      ...o,
      [k]: x,
      ...(adding &&
        ['rentAmount', 'rentFrequency'].includes(k) && {
          deposit: follow(o.deposit, maxDeposit(perMonth(o)), maxDeposit(perMonth({ ...o, [k]: x }))),
        }),
    }));
  const external = adding && preset?.type === 'EXTERNAL'; // a tenancy arranged elsewhere: only what is needed to keep it here
  const fields = TENANCY_FIELDS.filter(
    x =>
      (!x.show || x.show(v, tenancy)) && (!external || ['startDate', 'rentFrequency', 'rentAmount'].includes(x.name)),
  ).map(x =>
    x.name === 'depositProvider'
      ? {
          ...x,
          options: [...new Set([...DEPOSIT_SCHEMES, row?.detail?.deposit?.provider].filter(Boolean))].map(k => [k, k]),
        }
      : x,
  );
  const has = k => fields.some(x => x.name === k);
  const setT = (i, k, x) => setV(o => ({ ...o, tenants: o.tenants.map((t, j) => (j === i ? { ...t, [k]: x } : t)) }));
  const submit = async e => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    const { standingOrderReference: ref, administrator, ...rest } = v,
      body = {
        ...rest,
        ...(ref && { standingOrderReference: ref }),
        ...(v.depositType === 'NONE' && { deposit: 0 }),
        propertyId: +v.propertyId,
        stage: +v.stage,
        endDate: (has('endDate') && v.endDate) || null,
        tenancyEndDate: (has('tenancyEndDate') && v.tenancyEndDate) || null,
        ...(adding && { addedBy: +(v.addedBy ?? staff.me) || null }),
      };
    if (mode === 'edit' && row.tenancy.stage === 4 && body.stage === 3) delete body.stage; // both show as "Referencing"
    try {
      const saved = await api(adding ? '/tenancies' : `/tenancies/${row.id}`, {
        method: adding ? 'POST' : 'PUT',
        body,
      });
      if (adding && administrator)
        await api(`/tenancies/${saved.id}/staff`, { method: 'PUT', body: { administrator: +administrator } });
      await done(mode, saved);
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  return (
    <Modal
      wide
      title={mode === 'edit' ? 'Edit tenancy' : external ? 'Add external tenancy' : 'Add new tenancy'}
      onClose={close}
    >
      {!props || (adding && !staff) ? (
        <p>Loading…</p>
      ) : (
        <form className="form" onSubmit={submit}>
          <div className="form-grid">
            <div className="wide">
              <FormField
                f={{
                  ...PROPERTY,
                  options: props.filter(p => !p.archived || p.id === +v.propertyId).map(p => [p.id, p.label]),
                }}
                value={v.propertyId}
                set={x => set('propertyId', x)}
              />
            </div>
            {fields.map(x => (
              <FormField key={x.name} f={x} value={v[x.name]} set={y => set(x.name, y)} />
            ))}
            {adding && (
              <FormField
                f={f('addedBy', 'Added by', 'select', { ...req, options: staff.agents.map(a => [a.id, a.label]) })}
                value={v.addedBy ?? staff.me}
                set={y => set('addedBy', y)}
              />
            )}
            {adding && !external && perMonth(v) > 0 && v.depositType !== 'NONE' && (
              <p className="muted wide" style={{ margin: 0 }}>
                The deposit is filled in as {depositWeeks(perMonth(v))} weeks' rent (£
                {maxDeposit(perMonth(v)).toFixed(2)}), the most the law allows. You can change it.
              </p>
            )}
          </div>
          {!external && (
            <details className="more-terms">
              <summary>Agreement, bills and special conditions</summary>
              <div className="form-grid">
                {MORE_FIELDS.filter(x => !x.show || x.show(v)).map(x => (
                  <FormField
                    key={x.name}
                    f={{
                      ...x,
                      ...(adding &&
                        x.name === 'countersigner' && {
                          options: [['', 'As set on the landlord’s page'], ...x.options],
                        }),
                      ...(x.name === 'standingOrderReference' &&
                        row?.detail?.main?.standingOrderReference && {
                          label: `Payment reference (now ${row.detail.main.standingOrderReference}; empty = no change)`,
                        }),
                    }}
                    value={v[x.name]}
                    set={y => set(x.name, y)}
                  />
                ))}
                {adding && (
                  <FormField
                    f={f('administrator', 'Who will manage the tenancy?', 'select', {
                      options: [['', 'Same as “Added by”'], ...staff.agents.map(a => [a.id, a.label])],
                    })}
                    value={v.administrator}
                    set={y => set('administrator', y)}
                  />
                )}
              </div>
              <ClauseList
                label="Additional clauses"
                help="Written into the tenancy agreement."
                add="Add a clause"
                value={v.clauses}
                set={x => set('clauses', x)}
              />
              <ClauseList
                label="Special conditions"
                help="Shown to the landlord in the offer notice, for example that the carpets are replaced before the tenants move in."
                add="Add a special condition"
                plain
                value={v.specialConditions}
                set={x => set('specialConditions', x)}
              />
            </details>
          )}
          <h3 style={{ margin: 0 }}>Tenants</h3>
          <p className="muted" style={{ margin: 0 }}>
            {external ? 'Optional. ' : ''}Tenants sign in with the email you enter here.{' '}
            {external
              ? 'Nothing is sent to them.'
              : adding
                ? 'Nothing is sent yet: on the next page you check the details, then contact them.'
                : 'To email them, use “Contact tenants” on the tenancy page.'}
          </p>
          {v.tenants.map((t, i) => (
            <div className="tenant-row" key={t.id ?? 'n' + t.key}>
              {TENANT_FIELDS.map(x => (
                <FormField key={x.name} f={x} value={t[x.name]} set={y => setT(i, x.name, y)} />
              ))}
              <div className="full">
                <FormField f={f('email', 'Email', 'email', req)} value={t.email} set={y => setT(i, 'email', y)} />
              </div>
              <div className="full">
                <FormField f={f('phone', 'Phone')} value={t.phone} set={y => setT(i, 'phone', y)} />
              </div>
              <div className="foot">
                <FormField
                  f={f('needsGuarantor', 'Needs a guarantor', 'checkbox')}
                  value={t.needsGuarantor}
                  set={y => setT(i, 'needsGuarantor', y)}
                />
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() =>
                    set(
                      'tenants',
                      v.tenants.filter((_, j) => j !== i),
                    )
                  }
                >
                  Remove tenant
                </button>
              </div>
            </div>
          ))}
          <div>
            <button
              type="button"
              className="btn outline"
              onClick={() => set('tenants', [...v.tenants, { key: Date.now() }])}
            >
              Add tenant
            </button>
          </div>
          {err && (
            <p className="error" role="alert">
              {err}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : mode === 'edit' ? 'Save changes' : 'Create tenancy'}
          </Button>
        </form>
      )}
    </Modal>
  );
}
