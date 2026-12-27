import { useNavigate, useParams, Link } from 'react-router-dom';
import { FaCheckCircle, FaExclamationCircle } from 'react-icons/fa';
import { Page, Card, ResourceTable, Tabs, Field, Badge, DataTable, Button, NotFound } from '../components/ui';
import { useState } from 'react';
import { useApi, api, base, addr, fmtDate, money, TENANCY_TYPES, STAGES, SERVICE_LEVEL, titleCase } from '../lib/api';
import { useCrud, actionsCol } from '../components/crud';
import { AccessRequests } from './AccessRequests';

const TABS = [['all', 'All tenancies'], ['open', 'Open applications'], ['current', 'Current tenancies'], ['rent-reviews', 'Rent reviews']];

// tenancies added here name the person; captured ones only have an agent id that matches a user
const addedBy = (t, agents) => t.detail?.main?.addedBy?.name || agents?.find(a => +a.agent_id === +t.detail?.main?.agentId)?.fullname || '-';

const cols = agents => [
  { key: 'p', title: 'Property', render: r => <><div>{addr(r.property.address)}</div><div className="sub">🏢 {r.property.companyName}</div></> },
  { key: 's', title: 'Contract start date', render: r => fmtDate(r.tenancy.startDate) },
  { key: 'e', title: 'Contract end date', render: r => fmtDate(r.tenancy.endDate) },
  { key: 'te', title: 'Tenancy end date', render: r => fmtDate(r.tenancy.tenancyEndDate) },
  { key: 't', title: 'Type', render: r => TENANCY_TYPES[r.tenancy.type] },
  { key: 'by', title: 'Added by', render: r => addedBy(r, agents) },
  { key: 'st', title: 'Status', render: r => <Badge tone={r.tenancy.stage === 6 ? 'green' : 'amber'}>{STAGES[r.tenancy.stage]}</Badge> },
];

export function Tenancies() {
  const { tab } = useParams();
  const nav = useNavigate();
  const params = tab === 'current' ? { 'tenancy.stage': 6 } : {};
  const open = r => nav(`${base}/tenancy/${r.id}/overview`);
  const crud = useCrud((mode, t) => mode === 'add' && open(t));
  const agents = useApi('/agents', { limit: 1000 }).data?.results;
  const columns = [...cols(agents), actionsCol(crud, 'tenancies')];
  return (
    <Page title="Tenancies" sub="Your list of tenancies that received the government Information Sheet (England) and Written Statement of Variation (Wales) can be accessed here."
      actions={<Button onClick={() => crud.add('tenancies')}>Add new tenancy</Button>}>
      {crud.ui}
      <AccessRequests role="tenant" />
      <Tabs items={TABS.map(([k, label]) => ({ to: `${base}/tenancies/${k}`, label }))} />
      {tab === 'open' ? <OpenTenancies key={crud.version} onOpen={open} columns={columns} />
        : tab === 'rent-reviews' ? <RentReviews onOpen={open} />
          : <ResourceTable key={tab} resource="tenancies" version={crud.version} params={{ ...params, sort: '-tenancy.startDate' }} columns={columns} onRowClick={open} />}
    </Page>
  );
}

function OpenTenancies({ onOpen, columns }) {
  const { data } = useApi('/tenancies', { limit: 1000, sort: '-tenancy.startDate' });
  const rows = data?.results.filter(t => t.tenancy.stage !== 6);
  return <Card><DataTable rows={rows} loading={!data} columns={columns} onRowClick={onOpen} /></Card>;
}

function RentReviews({ onOpen }) {
  const { data } = useApi('/tenancies', { limit: 1000, sort: '-tenancy.startDate' });
  const rows = data?.results.filter(t => t.detail?.['rent-review']);
  return <Card><p className="muted">Tenancies with rent review information. Use the Rent Reviews tab on a tenancy to start a review.</p>
    <DataTable rows={rows} loading={!data} onRowClick={onOpen} columns={[
      cols()[0], { key: 'r', title: 'Monthly rent', render: t => money(t.detail?.main?.monthlyRentalAmount) },
      { key: 'rv', title: 'Current review', render: t => t.detail['rent-review'].currentRentReview ? 'In progress' : 'Review unavailable' },
      { key: 'n', title: 'Past reviews', render: t => t.detail['rent-review'].rentReviews.length }]} /></Card>;
}

const STEPS = [['tenantSignUp', 'Tenant sign-up'], ['landlordOffer', 'Landlord offer'], ['referencing', 'Referencing'], ['finalSigning', 'Final signing'], ['execute', 'Execute']];

function Progress({ p, onExecute }) {
  const [err, setErr] = useState('');
  if (!p) return null;
  const steps = STEPS.filter(([k]) => p[k]?.isApplicable !== false);
  const current = steps.find(([k]) => p[k]?.status !== 'complete');
  return (
    <Card>
      <div className="progress" style={{ gridTemplateColumns: `repeat(${steps.length}, 1fr)` }}>
        {steps.map(([k, label]) => {
          const done = p[k]?.status === 'complete'; const cur = current?.[0] === k;
          return (
            <div key={k}>
              <div className={'bar' + (done ? ' done' : cur ? ' current' : '')} />
              <div style={{ fontWeight: cur ? 700 : 400 }}>{label}</div>
              <div className="muted">{done ? <><FaCheckCircle color="#5cb85c" /> Completed</> : cur ? <><FaExclamationCircle color="#f0a43a" /> {titleCase(p[k]?.statusReason || 'In progress')}</> : 'Not started'}</div>
            </div>
          );
        })}
      </div>
      {current?.[0] === 'execute' && (
        <div className="alert"><div><b><FaExclamationCircle color="#f0a43a" /> Execute</b><div>All parties have signed, time to execute the contract.</div>{err && <div className="error">{err}</div>}</div><Button onClick={() => onExecute().catch(e => setErr(e.message))}>Execute tenancy</Button></div>
      )}
    </Card>
  );
}

function EmailState({ log, tenant }) {
  const last = (log || []).findLast(e => e.tenantId === tenant.id);
  if (!last) return null;
  const when = new Date(last.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
  return last.status === 'sent' ? <div className="sub">Email sent to {last.to} on {when}</div> : <div className="error">Email to {last.to} failed on {when}: {last.error}</div>;
}

function EmailTenants({ t, onSent }) {
  const { data: mail } = useApi('/gmail/status');
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const send = async () => {
    setBusy(true); setErr('');
    try { await api(`/tenancies/${t.id}/emails`, { method: 'POST' }); onSent(); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return <>
    <Button variant="outline" disabled={busy || !mail?.ready} onClick={send}>{busy ? 'Sending…' : t.detail.emails?.length ? 'Resend emails' : 'Email tenants'}</Button>
    {mail && !mail.ready && <p className="muted">To email tenants, <Link to={`${base}/agent-manage-company/integrations`}>connect Gmail</Link>.</p>}
    {err && <p className="error" role="alert">{err}</p>}
  </>;
}

const TTABS = [['overview', 'Overview'], ['details', 'Details'], ['documents', 'Documents'], ['rent-reviews', 'Rent Reviews'], ['goodlord-guarantor', 'Goodlord Guarantor']];

export function TenancyDetail() {
  const { id, tab = 'overview' } = useParams();
  const nav = useNavigate();
  const { data: t, error, reload } = useApi(`/tenancies/${id}/full`);
  const agents = useApi('/agents', { limit: 1000 }).data?.results;
  const crud = useCrud(mode => (mode === 'del' ? nav(`${base}/tenancies/all`) : reload()));
  if (error) return <NotFound />;
  if (!t) return <Page><p>Loading…</p></Page>;
  const x = t.tenancy, d = t.detail || {}, m = d.main || {}, dep = d.deposit || {};
  const tenants = d.tenants || [];
  return (
    <Page crumb={<><Link to={`${base}/agent_manage_property/${t.property.id}/overview`}>{addr(t.property.address)}</Link> / Manage tenancy</>} title="Tenancy" actions={<div style={{ display: 'flex', gap: 10 }}><Button variant="outline" onClick={() => crud.edit('tenancies', t)}>Edit tenancy</Button><Button variant="ghost" onClick={() => crud.del('tenancies', t)}>Delete</Button></div>}>
      {crud.ui}
      <Tabs items={TTABS.map(([k, l]) => ({ to: `${base}/tenancy/${id}/${k}`, label: l }))} />

      {tab === 'overview' && <>
        <Progress p={d.progress} onExecute={async () => { await api(`/tenancies/${id}`, { method: 'PUT', body: { stage: 6 } }); reload(); }} />
        <div className="grid side">
          <Card title="Summary">
            <div className="kv"><div className="label">Address</div>{addr(t.property.address)}</div>
            <div className="kv"><div className="label">Added by</div>{addedBy(t, agents)}{m.addedBy?.at && `, ${fmtDate(m.addedBy.at)}`}</div>
            <div className="kv"><div className="label">Start date</div>{fmtDate(x.startDate)}</div>
            <div className="kv"><div className="label">Tenancy type</div>{TENANCY_TYPES[x.type]}</div>
            <div className="kv"><div className="label">Contract type</div>{SERVICE_LEVEL[x.serviceLevel] || x.serviceLevel}</div>
            <div className="kv"><div className="label">Deposit</div>{dep.type ? `${titleCase(dep.type.toLowerCase())} deposit of ${money(dep.amount, false)}${dep.provider ? `, held with ${dep.provider}` : ''}` : '-'}</div>
            <div className="kv"><div className="label">Rent Protection Insurance</div>{m.rentProtection?.policyId ? 'Covered' : 'Not covered'}</div>
            <h3>Rent Details</h3>
            <div className="kv"><div className="label">Monthly rent</div>{money(m.monthlyRentalAmount)}</div>
            <div className="kv"><div className="label">Rent due</div>{m.rentDetails?.dayOfMonth} {titleCase(m.rentDetails?.paymentFrequency)}</div>
            <div className="kv"><div className="label">Landlords</div>{t.landlords.map(l => <div key={l.id}><Link to={`${base}/landlords/${l.id}`}>{l.name}</Link></div>)}</div>
          </Card>
          <Card title="Tenants">
            {tenants.length ? tenants.map(tn => (
              <div className="person" key={tn.id}>
                <div className="circle">{tn.contactDetails?.forename?.[0]}</div>
                <div style={{ flex: 1 }}>
                  <b>{tn.contactDetails?.fullname}</b> {tn.referencing?.product && <Badge tone="blue">{titleCase(tn.referencing.product.toLowerCase())}</Badge>}
                  <div className="muted">{tn.allSigned ? 'Signed' : STAGES[tn.stage]} · {tn.email} · {tn.contactDetails?.phone}</div>
                  <div className="sub">Rent {money(tn.rent, false)} · Deposit {money(tn.securityDeposit, false)} {tn.referencing?.sections && '· ' + Object.entries(tn.referencing.sections).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(', ')}</div>
                  <EmailState log={d.emails} tenant={tn} />
                </div>
                <button className="link" onClick={() => crud.edit('tenancies', t)}>Edit</button>
              </div>
            )) : <p className="muted">{x.tenants.length} tenant(s)</p>}
            {tenants.length > 0 && <EmailTenants t={t} onSent={reload} />}
            {t.moves.length > 0 && <>
              <h3>Utility moves</h3>
              <DataTable rows={t.moves} onRowClick={() => nav(`${base}/agent_manage_property/${t.property.id}/utilities`)} columns={[
                { key: 't', title: 'Move', render: mv => mv.type }, { key: 'd', title: 'Date', render: mv => fmtDate(mv.moveDate) },
                { key: 'u', title: 'Utilities', render: mv => mv.utilityMoves.map(u => u.type).join(', ') }]} />
            </>}
          </Card>
        </div>
      </>}

      {tab === 'details' && (
        <div className="grid c2">
          <Card title="Tenancy" actions={<div style={{ display: 'flex', gap: 10 }}><Button variant="outline" onClick={() => crud.edit('tenancies', t)}>Edit tenancy</Button><Button variant="ghost" onClick={() => crud.del('tenancies', t)}>Delete</Button></div>}>
            <Field label="Tenancy ID">{x.id}</Field>
            <Field label="Type">{TENANCY_TYPES[x.type]}</Field>
            <Field label="Status"><Badge tone={x.stage === 6 ? 'green' : 'amber'}>{STAGES[x.stage]}</Badge></Field>
            <Field label="Start date">{fmtDate(x.startDate)}</Field>
            <Field label="End date">{x.endDate && fmtDate(x.endDate)}</Field>
            <Field label="Renewal">{x.isRenewal ? 'Yes' : 'No'}</Field>
            <Field label="Agreement template">{m.tenancyAgreementTemplateName}</Field>
            <Field label="Guide template">{m.tenancyGuideTemplateName}</Field>
            <Field label="Pets allowed">{m.petsAllowed == null ? null : m.petsAllowed ? 'Yes' : 'No'}</Field>
            <Field label="Standing order ref">{m.standingOrderReference}</Field>
          </Card>
          <Card title="Money">
            <Field label="Monthly rent">{money(m.monthlyRentalAmount)}</Field>
            <Field label="Annual rent">{money(m.annualRentalAmount)}</Field>
            <Field label="Holding deposit">{money(m.holdingDepositTotalAmount)}</Field>
            <Field label="Deposit">{dep.type && `${dep.type} · ${money(dep.amount, false)} · ${dep.provider || ''} (${dep.holder || ''})`}</Field>
            <Field label="Deposit registered">{dep.registeredDate ? fmtDate(dep.registeredDate) : 'No'}</Field>
            <Field label="Move in monies">{d['move-in-monies/summary'] ? `Requested ${money(d['move-in-monies/summary'].amountRequested)} · Paid ${money(d['move-in-monies/summary'].amountPaid)}` : x.moveInMoniesPaymentMethod}</Field>
            <Field label="Rent collection">{m.rentCollection?.enabled ? 'Enabled' : 'Not enabled'}</Field>
          </Card>
          <Card title="Special conditions">{(m.specialConditions || []).length ? m.specialConditions.map((c, i) => <p key={i}>{c.text || JSON.stringify(c)}</p>) : <p className="muted">None</p>}</Card>
          <Card title="Additional clauses">{(m.additionalClauses || []).length ? m.additionalClauses.map((c, i) => <p key={i}>{c.title || c.text || JSON.stringify(c).slice(0, 200)}</p>) : <p className="muted">None</p>}</Card>
        </div>
      )}

      {tab === 'documents' && <>
        <Card title="Contracts & Letters">
          <DataTable rows={[m.tenancyGuideTemplateName && { id: 1, n: 'Tenancy Guide' }, m.landlordOfferLetterTemplateName && { id: 2, n: 'Landlord Offer Letter' }, m.tenancyAgreementTemplateName && { id: 3, n: 'Tenancy Agreement' }].filter(Boolean)}
            empty="No documents" columns={[{ key: 'n', title: 'Document', render: r => r.n }, { key: 'd', title: '', render: () => <a>Download</a> }]} />
        </Card>
        <Card title="Referencing">
          <DataTable rows={tenants.flatMap(tn => ['Passport', 'Proof of address', 'Reference form', 'Reference Report'].map((doc, i) => ({ id: tn.id + '-' + i, doc, name: tn.contactDetails?.fullname })))}
            empty="No referencing documents" columns={[{ key: 'd', title: 'Document', render: r => r.doc }, { key: 'n', title: 'Applicant name', render: r => r.name }, { key: 'x', title: '', render: () => <a>Download</a> }]} />
        </Card>
      </>}

      {tab === 'rent-reviews' && (
        <Card title="Rent reviews">
          <Field label="Status">{d['rent-review']?.currentRentReview ? 'In progress' : 'Review unavailable'}</Field>
          <Field label="Last rent increase">{d['rent-review']?.rentReviews?.length ? fmtDate(d['rent-review'].rentReviews.at(-1).effectiveDate) : 'N/A'}</Field>
          <p className="muted">Explore the Rental Price Index to find out the average price for similar properties.</p>
        </Card>
      )}

      {tab === 'goodlord-guarantor' && (
        <Card title="Goodlord Guarantor">
          <Badge>Ineligible</Badge>
          <p>This tenant is not eligible for Goodlord Guarantor.</p>
          <p className="muted">Goodlord Guarantor is only available in tenancies where all tenants are on the Pro or Priority Reference Tier.</p>
        </Card>
      )}
    </Page>
  );
}
