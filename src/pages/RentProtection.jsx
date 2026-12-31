import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FaCreditCard, FaChevronRight } from 'react-icons/fa';
import { Page, Card, ResourceTable, Badge, Button, DataTable, Loading } from '../components/ui';
import { useApi, api, isoDay, base, addr, fmtDate, money, POLICY_STATUS } from '../lib/api';
import { CLAIM_STATUS, claimGroup, SCHEDULE_STATUS } from '../lib/tenancy';
import { useCrud, actionsCol, RowActions } from '../components/crud';

const crumb = label => <><Link to={`${base}/rent-protection`}>Rent protection</Link>{label && ' / ' + label}</>;

export function RentProtectionDashboard() {
  const { data: s, error, reload: again } = useApi('/rent-protection/summary');
  const { data: products, reload } = useApi('/rent-protection/products');
  const crud = useCrud(reload);
  if (!s) return <Loading error={error} reload={again} />;
  const pct = s.coverage, unpriced = (products || []).filter(p => !p.price).length;
  return (
    <Page crumb={crumb()} title="Rent protection dashboard">
      {crud.ui}
      {unpriced > 0 && <><h2 style={{ margin: '10px 0 14px' }}>Needs action</h2>
      <Card><div style={{ display: 'flex', alignItems: 'center', gap: 16 }}><FaCreditCard color="#f0a43a" size={22} /><span style={{ flex: 1 }}><b>Finish your pricing</b> {unpriced} {unpriced === 1 ? 'product has' : 'products have'} no landlord price yet</span><button className="link" onClick={() => document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' })}><FaChevronRight /> Set prices</button></div></Card></>}
      <h2 style={{ margin: '10px 0 14px' }}>Your policies</h2>
      <div className="grid c2">
        <Card title="Your coverage" extra={<Link to={`${base}/rent-protection/policies`}>View policies</Link>}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 24, padding: '20px 0' }}>
            <div className="donut" style={{ background: `conic-gradient(var(--teal) ${pct * 3.6}deg, #e8e8ea 0)` }}><div style={{ fontSize: 22, flexDirection: 'column' }}>{pct.toFixed(2)}%<small className="muted" style={{ fontSize: 12 }}>Protected</small></div></div>
            <p style={{ fontSize: 18 }}>of your properties have <Link to={`${base}/rent-protection/policies`}>active policies</Link></p>
          </div>
        </Card>
        <Card title="Policy statuses">
          {!Object.keys(s.statuses).length && <p className="muted">No policies yet.</p>}
          {Object.entries(s?.statuses || {}).map(([k, v]) => <div className="reminder" key={k}><b>{v}</b><span><Badge tone={POLICY_STATUS[k]?.[1]}>{POLICY_STATUS[k]?.[0] || k}</Badge></span></div>)}
        </Card>
      </div>
      <h2 style={{ margin: '24px 0 14px' }}>Your claims</h2>
      <Card title="Your open claims" extra={<Link to={`${base}/rent-protection/claims`}>View all claims</Link>}>
        <div className="grid c2">
          {[['schedule', 'Rent schedule needed', 'Send it to keep the claim moving'], ['review', 'Under review', 'New claims pending validation'], ['mediation', 'In mediation', 'Working with the tenant to recover rent'], ['progress', 'In progress', 'Accepted and moving forward with legal action (where applicable)']]
            .map(([k, t, d]) => <div key={k} className="reminder"><b>{s.openClaims[k]}</b><span><b>{t}</b><div className="muted">{d}</div></span></div>)}
        </div>
      </Card>
      <div id="products" />
      <Card title="Products" extra={<Button onClick={() => crud.add('products')}>Add product</Button>}>
        <p className="muted">The rent protection you offer. These are the choices under “Add rent protection”.</p>
        <DataTable rows={products} loading={!products} empty="No products yet" columns={[
          { key: 'c', title: 'Product', render: p => p.productCode }, { key: 'pr', title: 'Provider', render: p => p.provider },
          { key: 'r', title: 'Rent range', render: p => `${money(p.rentRange.from)} – ${money(p.rentRange.to)}` },
          { key: 'f', title: 'Provider fee', render: p => money(p.goodlordFee) }, { key: 'm', title: 'Term', render: p => `${p.months} months · ${p.paymentPlan}` },
          { key: 'lp', title: 'Landlord price', render: p => p.price ? money(p.price) : <Badge tone="amber">Not set</Badge> },
          { key: 'x', title: '', render: p => <RowActions crud={crud} r="products" row={p} /> }]} />
      </Card>
    </Page>
  );
}

export function Policies() {
  const nav = useNavigate();
  const crud = useCrud();
  return (
    <Page crumb={crumb('View policies')} title="View policies" actions={<div style={{ display: 'flex', gap: 10 }}><Button variant="outline" onClick={() => nav(`${base}/rent-protection`)}>Configure pricing</Button><Button onClick={() => nav(`${base}/transfer-rpi`)}>Add rent protection</Button></div>}>
      {crud.ui}
      <ResourceTable resource="policies" version={crud.version} params={{ sort: '-coverStartDate' }} onRowClick={r => r.propertyId && nav(`${base}/agent_manage_property/${r.propertyId}/overview`)} columns={[
        { key: 'a', title: 'Property address', render: r => addr(r.propertyAddress || r.address) },
        { key: 'p', title: 'Policy', render: r => <><div>{r.productDescription}</div><div className="sub">{r.uniqueReferenceNumber}</div></> },
        { key: 's', title: 'Start date', render: r => fmtDate(r.coverStartDate) },
        { key: 'e', title: 'End date', render: r => fmtDate(r.coverEndDate) },
        { key: 'st', title: 'Status', render: r => { const [l, t] = POLICY_STATUS[r.policyStatus] || [r.policyStatus]; return <Badge tone={t}>{l}</Badge>; } },
        { key: 'r', title: 'Renewal status', render: r => r.renewalStatus === 'opted_out' ? 'Opted out' : r.renewalStatus === 'auto_renewing' ? 'Auto renewing' : r.renewalStatus || '-' },
        { key: 'pv', title: 'Provider', render: r => r.provider },
        actionsCol(crud, 'policies'),
      ]} />
    </Page>
  );
}

export function LandlordRequests() {
  const crud = useCrud();
  return (
    <Page crumb={crumb('Landlord requests')} title="Landlord requests" actions={<Button onClick={() => crud.add('landlord_requests')}>Add request</Button>}>
      {crud.ui}
      <ResourceTable resource="landlord_requests" version={crud.version} columns={[
        { key: 'l', title: 'Landlord', render: r => r.landlord }, { key: 'a', title: 'Address', render: r => r.address },
        { key: 'r', title: 'Requested', render: r => fmtDate(r.requested) }, { key: 't', title: 'Tenancy start', render: r => fmtDate(r.tenancyStart) },
        { key: 'c', title: 'You charge', render: r => r.charge ? money(+r.charge, false) : '-' },
        { key: 's', title: 'Status', render: r => <Badge tone={{ Approved: 'green', Declined: 'red' }[r.status] || 'amber'}>{r.status}</Badge> }, actionsCol(crud, 'landlord_requests')]} />
    </Page>
  );
}

const CLAIM_FILTERS = [{ name: 'status', label: 'Status', options: CLAIM_STATUS.map(x => [x, x]) }, { name: 'schedule', label: 'Rent schedule', options: SCHEDULE_STATUS.map(x => [x, x]) }, { name: 'date', label: 'Claim date', type: 'range' }];
export function Claims() {
  const crud = useCrud();
  return (
    <Page crumb={crumb('View claims')} title="View claims" actions={<div style={{ display: 'flex', gap: 10 }}><a className="btn outline" style={{ textDecoration: 'none' }} href="/api/export/claims.csv">Download CSV</a><Button onClick={() => crud.add('claims')}>Add claim</Button></div>}>
      {crud.ui}
      <ResourceTable resource="claims" version={crud.version} filters={CLAIM_FILTERS} columns={[
        { key: 'a', title: 'Property address', render: r => r.address }, { key: 'd', title: 'Claim date', render: r => fmtDate(r.date) },
        { key: 's', title: 'Status', render: r => <Badge tone={{ done: 'grey', progress: 'blue' }[claimGroup(r)] || 'amber'}>{r.status}</Badge> }, { key: 'r', title: 'Rent schedule', render: r => r.rentSchedule },
        { key: 'o', title: 'Rent owed', render: r => (r.amount == null ? '-' : money(r.amount, false)) }, { key: 'pd', title: 'Payments to date', render: r => money(r.paid || 0, false) }, { key: 'l', title: 'Most recent payment', render: r => fmtDate(r.paidDate) }, actionsCol(crud, 'claims')]} />
    </Page>
  );
}

const STEPS = ['Select the property address', 'Select your type of cover', 'Enter rent details', 'Confirm eligibility', 'Select cover'];
export function AddRentProtection() {
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [v, setV] = useState({ cover: 'landlord', rent: '', eligible: false, start: isoDay() });
  const { data: props } = useApi('/options/properties');
  const { data: all } = useApi('/rent-protection/products');
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const products = (all || []).filter(p => !v.rent || (+v.rent * 100 >= p.rentRange.from.amount && +v.rent * 100 <= p.rentRange.to.amount));
  const next = () => setStep(step + 1);
  const choose = async p => {
    const end = new Date(v.start), day = end.getUTCDate(); end.setUTCMonth(end.getUTCMonth() + p.months); if (end.getUTCDate() !== day) end.setUTCDate(0); else end.setUTCDate(day - 1); // cover ends the day before the next term would start
    setErr(''); setBusy(true);
    try {
      await api('/policies', { method: 'POST', body: { propertyId: +v.propertyId, provider: p.provider, productDescription: `${p.months}-month (${p.productCode})`, coverStartDate: v.start, coverEndDate: end.toISOString().slice(0, 10), policyStatus: 'requested', renewalStatus: 'opted_out', paidBy: v.cover, monthlyRent: +v.rent, fee: p.goodlordFee, price: p.price } });
      nav(`${base}/rent-protection/policies`);
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  if (all && !all.length) return <Page crumb={crumb('Add rent protection')} title="Add rent protection"><Card><h3>No products yet</h3><p>First add the rent protection products you offer.</p><Button onClick={() => nav(`${base}/rent-protection`)}>Add products</Button></Card></Page>;
  return (
    <Page crumb={crumb('Add rent protection')} title="Add rent protection">
      <div className="steps">{STEPS.map((t, i) => <div key={t} className={i === step ? 'active' : ''}><span>{i + 1}</span>{t}</div>)}</div>
      <Card>
        {step === 0 && <><h3>Select the property address</h3>
          <select className="input" value={v.propertyId || ''} onChange={e => setV({ ...v, propertyId: e.target.value })}>
            <option value="">Choose a property…</option>{props?.filter(p => !p.archived).map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select><p><Button disabled={!v.propertyId} onClick={next}>Continue</Button></p></>}
        {step === 1 && <><h3>Select your type of cover</h3>
          {[['landlord', 'Landlord policy – the landlord pays for the cover'], ['agent', 'Agent policy – you pay and recharge the landlord']].map(([k, l]) =>
            <label key={k} style={{ display: 'block', margin: '10px 0' }}><input type="radio" checked={v.cover === k} onChange={() => setV({ ...v, cover: k })} /> {l}</label>)}
          <Button onClick={next}>Continue</Button></>}
        {step === 2 && <><h3>Enter rent details</h3><label>Monthly rent (£) <input className="input" type="number" value={v.rent} min="0" onChange={e => setV({ ...v, rent: e.target.value })} /></label><p><label>Cover starts on <input className="input" type="date" value={v.start} onChange={e => setV({ ...v, start: e.target.value })} /></label></p><p><Button disabled={!(+v.rent > 0) || !v.start} onClick={next}>Continue</Button></p></>}
        {step === 3 && <><h3>Confirm eligibility</h3><label><input type="checkbox" checked={v.eligible} onChange={e => setV({ ...v, eligible: e.target.checked })} /> All tenants passed referencing and the rent is not in arrears</label><p><Button disabled={!v.eligible} onClick={next}>Continue</Button></p></>}
        {step === 4 && <><h3>Select cover</h3>
          <p className="muted">The policy is recorded here as requested. The provider is not contacted: arrange the cover with them, then change its status to Approved.</p>
          {err && <p className="error" role="alert">{err}</p>}
          <DataTable rows={products} loading={!all} empty="No product matches this rent" columns={[
            { key: 'c', title: 'Product', render: p => p.productCode }, { key: 'm', title: 'Term', render: p => `${p.months} months` }, { key: 'f', title: 'Provider fee', render: p => money(p.goodlordFee) }, { key: 'lp', title: 'Landlord price', render: p => (p.price ? money(p.price) : '-') },
            { key: 'x', title: '', render: p => <Button disabled={busy} onClick={() => choose(p)}>Select</Button> }]} />
        </>}
        {step > 0 && <p><a onClick={() => setStep(step - 1)} style={{ cursor: 'pointer' }}>‹ Back</a></p>}
      </Card>
    </Page>
  );
}
