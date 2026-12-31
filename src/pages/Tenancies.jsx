import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { FaCheckCircle, FaExclamationCircle } from 'react-icons/fa';
import { Page, Card, ResourceTable, Tabs, Field, Badge, DataTable, Button, Form, Loading, Modal, NotFound } from '../components/ui';
import { useEffect, useState } from 'react';
import { useApi, api, base, addr, isoDay, fmtDate, money, TENANCY_TYPES, STAGES, SERVICE_LEVEL, titleCase } from '../lib/api';
import { useCrud, actionsCol, TENANCY_DOCS } from '../components/crud';
import { ContactTenants } from '../components/ContactTenants';
import { ActivityLog, AgreementCard, CancelCard, GuideCard, Occupiers, OfferCard, RentShares, ReportCard, StaffRow, TermsCards } from './TenancyParts';
import { refState, TenantForm } from './TenantPage';
import { sentTo, useAct } from '../components/useAct';
import { FORM_4A, FREQUENCY } from '../lib/tenancy';
import { TestServices } from '../components/TestServices';
import { AccessRequests } from './AccessRequests';

const TABS = [['all', 'All tenancies'], ['open', 'Open applications'], ['current', 'Current tenancies'], ['ending', 'Ending soon'], ['rent-reviews', 'Rent reviews']];

// tenancies added here name the person; captured ones only have an agent id that matches a user
const addedBy = (t, agents) => t.detail?.main?.addedBy?.name || agents?.find(a => +a.agent_id === +t.detail?.main?.agentId)?.fullname || '-';

const cols = agents => [
  { key: 'p', title: 'Property', render: r => <><div>{addr(r.property.address)}</div><div className="sub">{(r.detail?.tenants || []).map(x => x.contactDetails?.fullname).filter(Boolean).join(', ')}</div></> },
  { key: 's', title: 'Contract start date', render: r => fmtDate(r.tenancy.startDate) },
  { key: 'e', title: 'Contract end date', render: r => fmtDate(r.tenancy.endDate) },
  { key: 'te', title: 'Tenancy end date', render: r => fmtDate(r.tenancy.tenancyEndDate) },
  { key: 't', title: 'Type', render: r => TENANCY_TYPES[r.tenancy.type] },
  { key: 'by', title: 'Added by', render: r => addedBy(r, agents) },
  { key: 'st', title: 'Status', render: r => <Badge tone={r.tenancy.stage === 6 ? 'green' : 'amber'}>{STAGES[r.tenancy.stage]}</Badge> },
];

const filtersFor = agents => { const people = (agents || []).filter(a => a.email).map(a => [a.id, a.fullname]); return [
  { name: 'start', label: 'Contract start date', type: 'range' }, { name: 'end', label: 'Contract end date', type: 'range' }, { name: 'tenancyEnd', label: 'Tenancy end date', type: 'range' }, { name: 'type', label: 'Type', options: Object.entries(TENANCY_TYPES) },
  { name: 'completed', label: 'Completed', type: 'yesno' }, { name: 'renewal', label: 'Renewals', type: 'yesno', yes: 'Only renewals', no: 'No renewals' }, { name: 'archived', label: 'Archived properties', type: 'yesno', yes: 'Only archived', no: 'Not archived' },
  { name: 'administrator', label: 'Managed by', options: people }, { name: 'addedBy', label: 'Added by', options: people }]; };
export function Tenancies() {
  const { tab } = useParams();
  const nav = useNavigate();
  const view = ['open', 'current', 'ending'].includes(tab) ? tab : '', [approved, setApproved] = useState(0);
  const open = (r, page = 'overview') => nav(`${base}/tenancy/${r.id}/${page}`);
  const crud = useCrud((mode, t) => mode === 'add' && open(t));
  const agents = useApi('/agents', { limit: 1000 }).data?.results;
  const columns = [...cols(agents), actionsCol(crud, 'tenancies')];
  return (
    <Page title="Tenancies" sub={view === 'ending' ? 'Tenancies that end within 60 days. Add a move out from the property page.' : undefined}
      actions={<Button onClick={() => crud.add('tenancies')}>Add new tenancy</Button>}>
      {crud.ui}
      <AccessRequests role="tenant" onApproved={() => setApproved(n => n + 1)} />
      <Tabs items={TABS.map(([k, label]) => ({ to: `${base}/tenancies/${k}`, label }))} />
      {tab === 'rent-reviews' ? <RentReviews onOpen={open} />
          : <ResourceTable key={tab} resource="tenancies" version={crud.version + approved} filters={filtersFor(agents)} params={{ view, sort: '-tenancy.startDate' }} columns={columns} onRowClick={r => open(r)} />}
    </Page>
  );
}

const reviewOf = t => t.detail?.['rent-review'] || {};
const lastReview = t => reviewOf(t).rentReviews?.at(-1);
function RentReviews({ onOpen }) {
  return <ResourceTable resource="tenancies" params={{ view: 'current', sort: '-tenancy.startDate' }} onRowClick={r => onOpen(r, 'rent-reviews')} columns={[
    cols()[0], { key: 'r', title: 'Monthly rent', render: t => money(t.detail?.main?.monthlyRentalAmount) },
    { key: 'l', title: 'Last change', render: t => (lastReview(t) ? fmtDate(lastReview(t).effectiveDate) : '-') },
    { key: 'rv', title: 'Review', render: t => { const c = reviewOf(t).currentRentReview; return c ? <Badge tone="amber">{money(c.rent, false)} from {fmtDate(c.effectiveDate)}</Badge> : 'None'; } }]} />;
}

const sentence = s => { const x = titleCase(s).toLowerCase(); return x[0].toUpperCase() + x.slice(1); };
const STEPS = [['tenantSignUp', 'Tenant sign-up'], ['landlordOffer', 'Landlord offer'], ['referencing', 'Referencing'], ['finalSigning', 'Final signing'], ['execute', 'Execute']];

function Progress({ p, onExecute }) {
  const [err, setErr] = useState('');
  if (!p) return null;
  const steps = STEPS.filter(([k]) => p[k]?.isApplicable !== false);
  const current = steps.find(([k]) => k !== 'landlordOffer' && p[k]?.status !== 'complete');
  return (
    <Card>
      <div className="progress" style={{ gridTemplateColumns: `repeat(${steps.length}, 1fr)` }}>
        {steps.map(([k, label]) => {
          const done = p[k]?.status === 'complete'; const cur = current?.[0] === k || p[k]?.status === 'in-progress';
          return (
            <div key={k}>
              <div className={'bar' + (done ? ' done' : cur ? ' current' : '')} />
              <div style={{ fontWeight: cur ? 700 : 400 }}>{label}</div>
              <div className="muted">{done ? <><FaCheckCircle color="#5cb85c" /> Completed</> : cur ? <><FaExclamationCircle color="#f0a43a" /> {sentence(p[k]?.statusReason || 'In progress')}</> : 'Not started'}</div>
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

function EmailState({ log, tenant, landlord }) {
  const last = (log || []).findLast(e => (tenant ? e.tenantId === tenant.id : e.landlordId === landlord.id));
  if (!last) return null;
  const when = new Date(last.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
  return last.status === 'sent' ? <div className="sub">{last.about || 'Email'}: sent to {last.to} on {when}{last.documents?.length > 0 && `, with ${last.documents.join(', ')}`}</div> : <div className="error">Email to {last.to} failed on {when}: {last.error}</div>;
}

// What the agent has to do next, when the tenancy waits for the agent
const PAY_STATUS = { open: ['Not paid yet', 'grey'], processing: ['On its way', 'amber'], paid: ['Paid', 'green'], expired: ['Not completed', 'grey'] };
function OnlinePayments({ t, reload }) {
  const { act, busy, message } = useAct(reload), [sp, setSp] = useSearchParams(), back = sp.get('payment') === 'back', list = t.onlinePayments, test = t.stripe === 'test' && t.moveInPayment.total > 0 && !t.moveInPayment.receivedAt, path = `/tenancies/${t.id}`;
  useEffect(() => { if (back) api(path + '/payments/check', { method: 'POST' }).catch(() => {}).finally(() => { setSp({}, { replace: true }); reload(); }); }, [back, path, reload, setSp]);
  if (!list.length && !test) return null;
  return <Card title="Online payments" extra={list.some(x => ['open', 'processing'].includes(x.status)) && <Button variant="outline" disabled={busy} onClick={() => act(() => api(path + '/payments/check', { method: 'POST' }))}>Check again</Button>}>
    {test && <div className="alert" style={{ marginTop: 0 }}><div><b>Stripe is in test mode</b><div>Try the move-in payment of {money(t.moveInPayment.total, false)} with a pretend card. No money moves, tenants don't see it, and the tenancy is not marked as paid.</div></div><Button variant="outline" disabled={busy} onClick={() => act(async () => { const { url } = await api(path + '/test-payment', { method: 'POST' }); window.location.assign(url); })}>Try a test payment</Button></div>}
    {message}{list.map(x => { const [l, tone] = PAY_STATUS[x.status] || [x.status, 'grey']; return <div key={x.session} className="reminder"><span><b>{money(x.amount)}</b> {x.mode === 'test' && <Badge tone="amber">TEST</Badge>} <Badge tone={tone}>{l}</Badge><div className="sub">{x.started_by}, {fmtDate(x.paid_at || x.created_at)}</div>{x.problem && <div className="error">{x.problem}. Look at it in Stripe.</div>}</span></div>; })}
  </Card>;
}

function NextStep({ t, act, onContact, onAgreement, onSigning }) {
  const [sending, setSending] = useState(false), p = t.moveInPayment, waiting = Object.values(t.portal || {}).filter(x => x.next).length;
  const remind = async () => { setSending(true); await act(() => api(`/tenancies/${t.id}/emails`, { method: 'POST', body: { type: 'next' } })); setSending(false); };
  const Remind = ({ label }) => <Button variant="outline" disabled={sending} onClick={remind}>{sending ? 'Sending…' : label}</Button>;
  const { stage } = t.tenancy, agreement = (t.detail?.files || []).some(f => f.type === 'agreement');
  const box = (title, text, button) => <Card><div className="alert" style={{ marginTop: 0 }}><div><b>{title}</b><div>{text}</div></div>{button}</div></Card>;
  if ([1, 2].includes(stage) && !t.detail?.emails?.some(e => e.status === 'sent')) return box('Check the details, then contact the tenants', 'The tenants have not been emailed yet. Make sure everything is correct first.', <Button onClick={onContact}>Contact tenants</Button>);
  if (stage === 2) return box('Waiting for the tenants', 'They have to complete their application.', waiting > 0 && <Remind label="Send a reminder" />);
  if (stage === 5 && agreement) return box('Waiting for signatures', 'The agreement is ready. Email the landlords and tenants who still have to sign it.', waiting + t.landlordsToSign.length > 0 && <Remind label="Email them to sign" />);
  if ([6, 7].includes(stage) && (t.detail?.tenants || []).some(x => x.signedAt) && t.detail?.main?.addedBy && !p.receivedAt && p.total > 0) return box(`Move-in payment: ${money(p.total, false)}`, `First rent payment ${money(p.rent, false)}${p.dueOn ? ` (due ${fmtDate(p.dueOn)})` : ''} and deposit ${money(p.deposit, false)}${p.holding ? `, less the holding deposit of ${money(p.holding, false)}` : ''}. The tenants see how to pay in their account.`,
    <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{waiting > 0 && <Remind label="Email tenants to pay" />}<Button onClick={() => confirm('Have you received the full amount?') && act(() => api(`/tenancies/${t.id}/move-in-payment`, { method: 'PUT', body: { received: true } }))}>Mark as received</Button></span>);
  if (stage === 5 && !agreement) return box('Add the tenancy agreement', 'Write it from your template or upload your own, under “Tenancy agreement” below. The landlord and tenants can then read and sign it.', <Button onClick={onAgreement}>Upload agreement</Button>);
  if ([3, 4].includes(stage)) return box('Referencing', 'Check the reference forms below. When you are happy with them, move on to final signing.', <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{waiting > 0 && <Remind label="Send a reminder" />}<Button onClick={onSigning}>Go to final signing</Button></span>);
  return null;
}

// The offer notice can go to the landlord while the tenants are still busy
function OfferStep({ t, reload }) {
  const { act, busy, message } = useAct(reload), waits = t.detail?.progress?.landlordOffer?.statusReason === 'readyToSend';
  if (!waits || ![2, 3, 4].includes(t.tenancy.stage) || !t.detail?.emails?.some(e => e.status === 'sent')) return null;
  return <Card><div className="alert" style={{ marginTop: 0 }}><div><b>Landlord offer</b><div>When you're ready, the offer notice can be sent to the landlord.</div>{message}</div><Button disabled={busy} onClick={() => confirm('Email the offer notice to the landlord?') && act(() => api(`/tenancies/${t.id}/offer`, { method: 'POST' }).then(sentTo), x => x)}>{busy ? 'Sending…' : 'Send offer notice'}</Button></div></Card>;
}

const STEP_NAMES = { yourDetails: 'contact details', tenancyDocuments: 'agreement read', tenancyGuide: 'guide signed', metadata: 'about them', marketingPreferences: 'marketing' };
// What this tenant did in their own portal
function TenantPortal({ t, tn, act }) {
  const p = t.portal?.[tn.id]; if (!p) return null;
  const done = p.steps.filter(k => p.application[k]), g = p.guarantor, a = p.application.metadata, path = `/tenancies/${t.id}/tenants/${tn.id}`;
  const answer = accept => act(() => api(`${path}/guarantor`, { method: 'POST', body: { accept } }));
  return <>
    {(done.length > 0 || tn.stage <= 2) && <div className="sub">Application: {done.length} of {p.steps.length} steps{done.length > 0 && done.length < p.steps.length && ` (${done.map(k => STEP_NAMES[k]).join(', ')})`}</div>}
    {a && <div className="sub">{[a.isStudent && 'Student', a.firstTimeRenting && 'First time renting', [true, 'yes'].includes(a.utilitiesHelp) && 'Would like help with utilities', a.occupants && `${a.occupants} ${a.occupants === 1 ? 'person' : 'people'} in ${a.households} ${a.households === 1 ? 'household' : 'households'}`].filter(Boolean).join(' · ')}</div>}
    {a?.occupants >= 3 && a.households > 1 && !t.propertyFull?.detail?.isHmo && <div className="error">Three or more people from more than one household: this home may be an HMO. Check whether it <a href="https://www.gov.uk/find-licences/house-in-multiple-occupation-licence" target="_blank" rel="noreferrer">needs a licence</a>.</div>}
    {tn.stage > 2 && t.tenancy.stage < 6 && (p.references || p.next === 'references') && <div className="sub">References: {refState(p.references)} <Link to={`${base}/tenancy/${t.id}/tenant/${tn.id}/referencing`}>{p.references?.submittedAt && !p.references.passedAt && !p.references.rejectedAt ? 'Review' : 'View'}</Link></div>}
    {tn.guarantor?.name && <div className="sub">Guarantor: {[tn.guarantor.name, tn.guarantor.email, tn.guarantor.phone].filter(Boolean).join(' · ')}</div>}
    {!tn.guarantor?.name && !g && tn.needsGuarantor && <div className="sub">Needs a guarantor</div>}
    {g && <div className="alert"><div><b>Suggested guarantor</b><div>{[g.title, g.firstName, g.lastName].filter(Boolean).join(' ')}</div><div className="sub">{[g.email, g.phone].filter(Boolean).join(' · ')}</div></div><span style={{ display: 'flex', gap: 8 }}><Button onClick={() => answer(true)}>Accept</Button><Button variant="outline" onClick={() => confirm('Refuse this guarantor? The tenant can then suggest someone else.') && answer(false)}>Refuse</Button></span></div>}
    {p.deleteRequestedAt && <div className="error">Asked for their account to be deleted on {fmtDate(p.deleteRequestedAt)}</div>}
  </>;
}

function RentReview({ t, act, reload }) {
  const [edit, setEdit] = useState(false), r = t.detail?.['rent-review'] || {}, now = r.currentRentReview, assured = ['ASSURED', 'AST'].includes(t.tenancy.type), path = `/tenancies/${t.id}/rent-review`;
  return (
    <Card title="Rent reviews" extra={t.tenancy.stage === 6 && <Button onClick={() => setEdit(true)}>{now ? 'Change review' : 'Start a review'}</Button>}>
      <Field label="Rent now">{money(t.detail?.main?.monthlyRentalAmount)}</Field>
      {now ? <><Field label="New rent">{money(now.rent, false)} from {fmtDate(now.effectiveDate)}</Field><Field label="Notice given to the tenants on">{fmtDate(now.servedOn)}</Field>{now.billsIncluded && <Field label="Bills in the rent">{now.billsNote || 'Yes'}</Field>}<Field label="Started">{fmtDate(now.startedAt)} by {now.startedBy}</Field>
        <p style={{ display: 'flex', gap: 10 }}><Button disabled={now.effectiveDate > isoDay()} onClick={() => act(() => api(path + '/apply', { method: 'POST' }))}>Apply the new rent</Button><Button variant="ghost" onClick={() => confirm('Cancel this rent review?') && act(() => api(path, { method: 'DELETE' }))}>Cancel review</Button></p>
        {now.effectiveDate > isoDay() && <p className="muted">You can apply it from {fmtDate(now.effectiveDate)}. Until then the rent stays the same.</p>}</> : <Field label="Status">{t.tenancy.stage === 6 ? 'No review in progress' : 'Available once the tenancy is complete'}</Field>}
      {assured && <p className="muted">In England a rent increase needs the official notice, <a href={FORM_4A} target="_blank" rel="noreferrer">Form 4A on GOV.UK</a>, given to the tenants at least 2 months before. The rent can go up once a year, not in the first year, and the new rent starts on the first day of a rent period. This site records it; you give the notice.</p>}
      <DataTable rows={(r.rentReviews || []).map((x, i) => ({ ...x, id: i })).reverse()} empty="No earlier reviews" columns={[{ key: 'd', title: 'From', render: x => fmtDate(x.effectiveDate) }, { key: 'o', title: 'Old rent', render: x => (x.previousRent != null ? money(x.previousRent, false) : '-') }, { key: 'n', title: 'New rent', render: x => (x.rent != null ? money(x.rent, false) : '-') }, { key: 'b', title: 'Applied by', render: x => x.appliedBy || '-' }]} />
      {edit && <Modal title={now ? 'Change review' : 'Start a rent review'} onClose={() => setEdit(false)}><Form initial={now || { servedOn: isoDay() }} fields={[{ name: 'lastIncrease', label: 'Last rent increase in this tenancy (empty = never)', type: 'date' }, { name: 'rent', label: `New rent, paid ${(FREQUENCY[t.detail?.main?.rentDetails?.paymentFrequency] || FREQUENCY['every-calendar-month']).toLowerCase()} (£)`, type: 'number', required: true }, { name: 'servedOn', label: 'Notice given to the tenants on', type: 'date', required: true }, { name: 'effectiveDate', label: 'New rent starts on', type: 'date', required: true }, { name: 'billsIncluded', label: 'Bills are included in the rent', type: 'checkbox' }, { name: 'billsNote', label: 'Which bills, and how much of the rent?', show: v => v.billsIncluded }]} onSubmit={async v => { await api(path, { method: 'PUT', body: v }); setEdit(false); reload(); }} /></Modal>}
    </Card>
  );
}

const TTABS = [['overview', 'Overview'], ['details', 'Details'], ['documents', 'Documents'], ['rent-reviews', 'Rent Reviews'], ['activity', 'Activity log']];

export function TenancyDetail() {
  const { id, tab = 'overview' } = useParams();
  const nav = useNavigate();
  const { data: t, error, reload } = useApi(`/tenancies/${id}/full`), [err, setErr] = useState(''), [contact, setContact] = useState(false), [panel, setPanel] = useState('');
  const agents = useApi('/agents', { limit: 1000 }).data?.results;
  const crud = useCrud((mode, r) => (mode === 'del' && r.tenancy ? nav(`${base}/tenancies/all`) : reload()));
  if (error) return <NotFound />;
  if (!t) return <Loading />;
  const act = async fn => { setErr(''); try { await fn(); } catch (e) { setErr(e.message); } reload(); };
  const x = t.tenancy, d = t.detail || {}, m = d.main || {}, dep = d.deposit || {};
  const tenants = d.tenants || [];
  return (
    <Page crumb={<><Link to={`${base}/agent_manage_property/${t.property.id}/overview`}>{addr(t.property.address)}</Link> / Manage tenancy</>} title="Tenancy" actions={<div style={{ display: 'flex', gap: 10 }}><Button variant="outline" onClick={() => crud.edit('tenancies', t)}>Edit tenancy</Button><Button variant="ghost" onClick={() => crud.del('tenancies', t)}>Delete</Button></div>}>
      {contact && <ContactTenants t={t} crud={crud} version={crud.version} onClose={() => setContact(false)} onSent={reload} />}
      {crud.ui}{err && <p className="error" role="alert">{err}</p>}
      <Tabs items={TTABS.map(([k, l]) => ({ to: `${base}/tenancy/${id}/${k}`, label: l }))} />

      {tab === 'overview' && <>
        <Progress p={d.progress} onExecute={async () => { await api(`/tenancies/${id}`, { method: 'PUT', body: { stage: 6 } }); reload(); }} />
        <OnlinePayments t={t} reload={reload} />
        <NextStep t={t} act={act} onContact={() => setContact(true)} onAgreement={() => crud.add('tenancy_documents', { tenancyId: t.id, type: 'agreement' })} onSigning={() => act(() => api(`/tenancies/${id}`, { method: 'PUT', body: { stage: 5 } }))} />
        <OfferStep t={t} reload={reload} />
        <div className="grid side">
          <Card title="Summary">
            <div className="kv"><div className="label">Address</div>{addr(t.property.address)}</div>
            <StaffRow t={t} what="createdBy" label="Created by" name={addedBy(t, agents) + (m.addedBy?.at ? `, ${fmtDate(m.addedBy.at)}` : '')} reload={reload} />
            <StaffRow t={t} what="administrator" label="Assigned administrator" name={m.administrator?.name || addedBy(t, agents)} reload={reload} />
            <div className="kv"><div className="label">Start date</div>{fmtDate(x.startDate)}</div>
            <div className="kv"><div className="label">Tenancy type</div>{TENANCY_TYPES[x.type]}</div>
            <div className="kv"><div className="label">Contract type</div>{SERVICE_LEVEL[x.serviceLevel] || x.serviceLevel}</div>
            <div className="kv"><div className="label">Deposit</div>{dep.type ? `${titleCase(dep.type.toLowerCase())} deposit of ${money(dep.amount, false)}${dep.provider ? `, held with ${dep.provider}` : ''}` : '-'}</div>
            <div className="kv"><div className="label">Rent Protection Insurance</div>{t.covered ? 'Covered' : 'Not covered'}</div>
            <h3>Rent Details</h3>
            <div className="kv"><div className="label">Monthly rent</div>{money(m.monthlyRentalAmount)}</div>
            <div className="kv"><div className="label">Rent due</div>{titleCase([m.rentDetails?.dayOfMonth, m.rentDetails?.paymentFrequency].filter(Boolean).join(' ')) || '-'}</div>
            <div className="kv"><div className="label">Landlords</div>{t.landlords.map((l, i) => <div key={l.id}><Link to={`${base}/landlords/${l.id}`}>{l.name}</Link>{[5, 7].includes(x.stage) && <span className="muted"> · {x.landlords?.[i]?.signed ? `Signed${x.landlords[i].signedAt ? ` ${fmtDate(x.landlords[i].signedAt)}` : ''}` : 'Not signed yet'}</span>}<EmailState log={d.emails} landlord={l} /></div>)}</div>
          </Card>
          <Card title="Tenants">
            {tenants.length ? tenants.map(tn => (
              <div className="person" key={tn.id}>
                <div className="circle">{tn.contactDetails?.forename?.[0]}</div>
                <div style={{ flex: 1 }}>
                  <b>{tn.contactDetails?.fullname}</b> {tn.referencing?.product && <Badge tone="blue">{titleCase(tn.referencing.product.toLowerCase())}</Badge>}
                  <div className="muted">{tn.allSigned ? `Signed${tn.signedAt ? ` ${fmtDate(tn.signedAt)}` : ''}` : STAGES[tn.stage]} · {tn.email} · {tn.contactDetails?.phone}</div>
                  <div className="sub">Rent {money(tn.rent, false)} · Deposit {money(tn.securityDeposit, false)} {tn.referencing?.sections && '· ' + Object.entries(tn.referencing.sections).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(', ')}</div>
                  <EmailState log={d.emails} tenant={tn} />
                  <TenantPortal t={t} tn={tn} act={act} />
                </div>
                <Link to={`${base}/tenancy/${t.id}/tenant/${tn.id}/payments`}>View</Link>
              </div>
            )) : <p className="muted">{x.tenants.length} tenant(s)</p>}
            {tenants.length > 1 && <p className="sub">Rent split: {tenants.map(y => `${y.contactDetails?.forename} ${money(t.rentShares[y.id], false)}`).join(' · ')}</p>}
            {m.occupiers?.length > 0 && <p className="sub">Also living there: {m.occupiers.join(', ')}</p>}
            <p className="actions">{x.stage !== 6 && <Button variant="outline" onClick={() => setPanel('tenant')}>Add tenant</Button>}{tenants.length > 1 && <Button variant="ghost" onClick={() => setPanel('shares')}>Adjust rent shares</Button>}<Button variant="ghost" onClick={() => setPanel('occupiers')}>Permitted occupiers</Button></p>
            {panel === 'shares' && <RentShares t={t} onClose={() => setPanel('')} reload={reload} />}{panel === 'occupiers' && <Occupiers t={t} onClose={() => setPanel('')} reload={reload} />}
            {panel === 'tenant' && <Modal wide title="Add new tenant" onClose={() => setPanel('')}><TenantForm t={t} onDone={() => { setPanel(''); reload(); }} /></Modal>}
            {tenants.length > 0 && x.stage !== 6 && <Button variant="outline" onClick={() => setContact(true)}>{d.emails?.some(e => e.status === 'sent') ? 'Contact tenants again' : 'Contact tenants'}</Button>}
            {t.moves.length > 0 && <>
              <h3>Utility moves</h3>
              <DataTable rows={t.moves} onRowClick={() => nav(`${base}/agent_manage_property/${t.property.id}/utilities`)} columns={[
                { key: 't', title: 'Move', render: mv => mv.type }, { key: 'd', title: 'Date', render: mv => fmtDate(mv.moveDate) },
                { key: 'u', title: 'Utilities', render: mv => mv.utilityMoves.map(u => u.type).join(', ') }]} />
            </>}
          </Card>
        </div>
        <div className="grid c2 below">
          <OfferCard t={t} reload={reload} /><AgreementCard t={t} reload={reload} onUpload={() => crud.add('tenancy_documents', { tenancyId: t.id, type: 'agreement' })} />
          <ReportCard t={t} reload={reload} /><GuideCard t={t} reload={reload} /><CancelCard t={t} />
        </div>
        <TestServices id={t.id} />
      </>}

      {tab === 'activity' && <ActivityLog t={t} />}
      {tab === 'details' && <TermsCards t={t} onEdit={() => crud.edit('tenancies', t)} />}

      {tab === 'documents' && <>
        <Card title="Documents" extra={<Button variant="outline" onClick={() => crud.add('tenancy_documents', { tenancyId: t.id })}>Upload from device</Button>}>
          <p className="muted">The tenants can open these. The landlord can open the tenancy agreement.</p>
          <DataTable rows={(d.files || []).map(y => ({ ...y, id: y.fileId, tenancyId: t.id }))} empty="No documents yet" columns={[
            { key: 'n', title: 'File', render: y => <a href={y.fileUrl} target="_blank" rel="noreferrer">{y.fileName}</a> }, { key: 't', title: 'Type', render: y => Object.fromEntries(TENANCY_DOCS)[y.type] },
            { key: 'a', title: 'Added', render: y => `${fmtDate(y.addedAt)}, ${y.addedBy}` }, { key: 'x', title: '', render: y => <button className="btn ghost sm" onClick={() => crud.del('tenancy_documents', y)}>Delete</button> }]} />
        </Card>
      </>}

      {tab === 'rent-reviews' && (
        <RentReview t={t} act={act} reload={reload} />
      )}

    </Page>
  );
}
