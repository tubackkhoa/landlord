import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, DataTable, Page } from '../../components/ui';
import { api, base, isoDay, money, useApi } from '../../lib/api';
import { crumb } from './common';

const STEPS = [
  'Select the property address',
  'Select your type of cover',
  'Enter rent details',
  'Confirm eligibility',
  'Select cover',
];

export function AddRentProtection() {
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [v, setV] = useState({ cover: 'landlord', rent: '', eligible: false, start: isoDay() });
  const { data: props } = useApi('/options/properties');
  const { data: all } = useApi('/rent-protection/products');
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState('');
  const products = (all || []).filter(
    p => !v.rent || (+v.rent * 100 >= p.rentRange.from.amount && +v.rent * 100 <= p.rentRange.to.amount),
  );
  const next = () => setStep(step + 1);
  const choose = async p => {
    const end = new Date(v.start),
      day = end.getUTCDate();
    end.setUTCMonth(end.getUTCMonth() + p.months);
    if (end.getUTCDate() !== day) end.setUTCDate(0);
    else end.setUTCDate(day - 1); // cover ends the day before the next term would start
    setErr('');
    setBusy(true);
    try {
      await api('/policies', {
        method: 'POST',
        body: {
          propertyId: +v.propertyId,
          provider: p.provider,
          productDescription: `${p.months}-month (${p.productCode})`,
          coverStartDate: v.start,
          coverEndDate: end.toISOString().slice(0, 10),
          policyStatus: 'requested',
          renewalStatus: 'opted_out',
          paidBy: v.cover,
          monthlyRent: +v.rent,
          fee: p.goodlordFee,
          price: p.price,
        },
      });
      nav(`${base}/rent-protection/policies`);
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  if (all && !all.length)
    return (
      <Page crumb={crumb('Add rent protection')} title="Add rent protection">
        <Card>
          <h3>No products yet</h3>
          <p>First add the rent protection products you offer.</p>
          <Button onClick={() => nav(`${base}/rent-protection`)}>Add products</Button>
        </Card>
      </Page>
    );
  return (
    <Page crumb={crumb('Add rent protection')} title="Add rent protection">
      <div className="steps">
        {STEPS.map((t, i) => (
          <div key={t} className={i === step ? 'active' : ''}>
            <span>{i + 1}</span>
            {t}
          </div>
        ))}
      </div>
      <Card>
        {step === 0 && (
          <>
            <h3>Select the property address</h3>
            <select
              className="input"
              value={v.propertyId || ''}
              onChange={e => setV({ ...v, propertyId: e.target.value })}
            >
              <option value="">Choose a property…</option>
              {props
                ?.filter(p => !p.archived)
                .map(p => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
            </select>
            <p>
              <Button disabled={!v.propertyId} onClick={next}>
                Continue
              </Button>
            </p>
          </>
        )}
        {step === 1 && (
          <>
            <h3>Select your type of cover</h3>
            {[
              ['landlord', 'Landlord policy – the landlord pays for the cover'],
              ['agent', 'Agent policy – you pay and recharge the landlord'],
            ].map(([k, l]) => (
              <label key={k} style={{ display: 'block', margin: '10px 0' }}>
                <input type="radio" checked={v.cover === k} onChange={() => setV({ ...v, cover: k })} /> {l}
              </label>
            ))}
            <Button onClick={next}>Continue</Button>
          </>
        )}
        {step === 2 && (
          <>
            <h3>Enter rent details</h3>
            <label>
              Monthly rent (£){' '}
              <input
                className="input"
                type="number"
                value={v.rent}
                min="0"
                onChange={e => setV({ ...v, rent: e.target.value })}
              />
            </label>
            <p>
              <label>
                Cover starts on{' '}
                <input
                  className="input"
                  type="date"
                  value={v.start}
                  onChange={e => setV({ ...v, start: e.target.value })}
                />
              </label>
            </p>
            <p>
              <Button disabled={!(+v.rent > 0) || !v.start} onClick={next}>
                Continue
              </Button>
            </p>
          </>
        )}
        {step === 3 && (
          <>
            <h3>Confirm eligibility</h3>
            <label>
              <input type="checkbox" checked={v.eligible} onChange={e => setV({ ...v, eligible: e.target.checked })} />{' '}
              All tenants passed referencing and the rent is not in arrears
            </label>
            <p>
              <Button disabled={!v.eligible} onClick={next}>
                Continue
              </Button>
            </p>
          </>
        )}
        {step === 4 && (
          <>
            <h3>Select cover</h3>
            <p className="muted">
              The policy is recorded here as requested. The provider is not contacted: arrange the cover with them, then
              change its status to Approved.
            </p>
            {err && (
              <p className="error" role="alert">
                {err}
              </p>
            )}
            <DataTable
              rows={products}
              loading={!all}
              empty="No product matches this rent"
              columns={[
                { key: 'c', title: 'Product', render: p => p.productCode },
                { key: 'm', title: 'Term', render: p => `${p.months} months` },
                { key: 'f', title: 'Provider fee', render: p => money(p.goodlordFee) },
                { key: 'lp', title: 'Landlord price', render: p => (p.price ? money(p.price) : '-') },
                {
                  key: 'x',
                  title: '',
                  render: p => (
                    <Button disabled={busy} onClick={() => choose(p)}>
                      Select
                    </Button>
                  ),
                },
              ]}
            />
          </>
        )}
        {step > 0 && (
          <p>
            <a onClick={() => setStep(step - 1)} style={{ cursor: 'pointer' }}>
              ‹ Back
            </a>
          </p>
        )}
      </Card>
    </Page>
  );
}
