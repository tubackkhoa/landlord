import { useNavigate, useParams, Link } from 'react-router-dom';
import { FaCheckCircle, FaExclamationCircle } from 'react-icons/fa';
import { Page, Card, ResourceTable, Tabs, Field, Badge, DataTable, Button, Form, Loading, Modal, NotFound } from '../components/ui';
import { useState } from 'react';
import { useApi, api, base, addr, isoDay, site, fmtDate, money, TENANCY_TYPES, STAGES, SERVICE_LEVEL, titleCase } from '../lib/api';
import { useCrud, actionsCol, TENANCY_DOCS } from '../components/crud';
import { ContactTenants } from '../components/ContactTenants';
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
          : <ResourceTable key={tab} resource="tenancies" version={crud.version + approved} params={{ view, sort: '-tenancy.startDate' }} columns={columns} onRowClick={r => open(r)} />}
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

function EmailState({ log, tenant, landlord }) {
  const last = (log || []).findLast(e => (tenant ? e.tenantId === tenant.id : e.landlordId === landlord.id));
  if (!last) return null;
  const when = new Date(last.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
  return last.status === 'sent' ? <div className="sub">{last.about || 'Email'}: sent to {last.to} on {when}{last.documents?.length > 0 && `, with ${last.documents.join(', ')}`}</div> : <div className="error">Email to {last.to} failed on {when}: {last.error}</div>;
}

// What the agent has to do next, when the tenancy waits for the agent
function NextStep({ t, act, onContact, onAgreement, onSigning }) {
  const [sending, setSending] = useState(false), p = t.moveInPayment, waiting = Object.values(t.portal || {}).filter(x => x.next).length;
  const remind = async () => { setSending(true); await act(() => api(`/tenancies/${t.id}/emails`, { method: 'POST', body: { type: 'next' } })); setSending(false); };
  const Remind = ({ label }) => <Button variant="outline" disabled={sending} onClick={remind}>{sending ? 'Sending…' : label}</Button>;
  const { stage } = t.tenancy, agreement = (t.detail?.files || []).some(f => f.type === 'agreement');
  const box = (title, text, button) => <Card><div className="alert" style={{ marginTop: 0 }}><div><b>{title}</b><div>{text}</div></div>{button}</div></Card>;
  if ([1, 2].includes(stage) && !t.detail?.emails?.some(e => e.status === 'sent')) return box('Check the details, then contact the tenants', 'The tenants have not been emailed yet. Make sure everything is correct first.', <Button onClick={onContact}>Contact tenants</Button>);
  if (stage === 2) return box('Waiting for the tenants', 'They have to complete their application.', waiting > 0 && <Remind label="Send a reminder" />);
  if (stage === 5 && agreement) return box('Waiting for signatures', 'The agreement is ready. Email the landlords and tenants who still have to sign it.', waiting + t.landlordsToSign.length > 0 && <Remind label="Email them to sign" />);
  if ([6, 7].includes(stage) && (t.detail?.tenants || []).some(x => x.signedAt) && t.detail?.main?.addedBy && !p.receivedAt && p.total > 0) return box(`Move-in payment: ${money(p.total, false)}`, `First month's rent ${money(p.rent, false)} and deposit ${money(p.deposit, false)}${p.holding ? `, less the holding deposit of ${money(p.holding, false)}` : ''}. The tenants see how to pay in their account.`,
    <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{waiting > 0 && <Remind label="Email tenants to pay" />}<Button onClick={() => confirm('Have you received the full amount?') && act(() => api(`/tenancies/${t.id}/move-in-payment`, { method: 'PUT', body: { received: true } }))}>Mark as received</Button></span>);
  if (stage === 5 && !agreement) return box('Upload the tenancy agreement', 'The landlord and tenants can read and sign it once it is here.', <Button onClick={onAgreement}>Upload agreement</Button>);
  if ([3, 4].includes(stage)) return box('Referencing', 'Check the reference forms below. When you are happy with them, move on to final signing.', <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{waiting > 0 && <Remind label="Send a reminder" />}<Button onClick={onSigning}>Go to final signing</Button></span>);
  return null;
}

const STEP_NAMES = { yourDetails: 'contact details', tenancyDocuments: 'agreement read', tenancyGuide: 'guide signed', metadata: 'about them', marketingPreferences: 'marketing' };
// The reference form this tenant sent, to pass or send back
function ReferenceForm({ x, path, act }) {
  const [open, setOpen] = useState(false), [back, setBack] = useState(false), a = x.answers || {}, send = body => act(() => api(`${path}/references`, { method: 'POST', body }));
  if (!x.submittedAt) return <div className="sub">Reference form: {x.note ? `sent back (${x.note})` : 'not sent yet'}</div>;
  return <>
    <div className="sub">Reference form: {x.passedAt ? `passed by ${x.passedBy} on ${fmtDate(x.passedAt)}` : `received ${fmtDate(x.submittedAt)}`} <button className="link" onClick={() => setOpen(true)}>View</button></div>
    {open && <Modal title="Reference form" onClose={() => setOpen(false)}>
      {[['Date of birth', fmtDate(a.dateOfBirth)], ['Share code', a.shareCode], ['Current address', a.currentAddress], ['Lives now', a.housing], ['Landlord or agent', [a.landlordName, a.landlordContact].filter(Boolean).join(' · ')], ['Work', a.employment], ['Yearly income', money(a.yearlyIncome, false)], ['Employer', [a.employerName, a.employerContact].filter(Boolean).join(' · ')], ['Debt judgment in 6 years', a.adverseCredit ? 'Yes' : 'No'], ['Notes', a.notes]].map(([l, y]) => y && <Field key={l} label={l}>{y}</Field>)}
      <Field label="Files">{(x.files || []).map(f => <div key={f.fileId}><a href={`/api/files/${f.fileId}`} target="_blank" rel="noreferrer">{f.fileName}</a></div>)}</Field>
      <p className="muted">Contact the landlord and employer, and check the right to rent, yourself. This page only records the result.</p>
      {back ? <Form submitLabel="Send back" fields={[{ name: 'note', label: 'What should the tenant change?', type: 'textarea', required: true }]} onSubmit={async v => { await send({ result: 'returned', note: v.note }); setOpen(false); setBack(false); }} />
        : !x.passedAt && <p style={{ display: 'flex', gap: 10 }}><Button onClick={async () => { await send({ result: 'passed' }); setOpen(false); }}>Pass</Button><Button variant="outline" onClick={() => setBack(true)}>Send back</Button></p>}
    </Modal>}
  </>;
}
// What this tenant did in their own portal
function TenantPortal({ t, tn, act }) {
  const p = t.portal?.[tn.id]; if (!p) return null;
  const done = p.steps.filter(k => p.application[k]), g = p.guarantor, a = p.application.metadata, path = `/tenancies/${t.id}/tenants/${tn.id}`;
  const answer = accept => act(() => api(`${path}/guarantor`, { method: 'POST', body: { accept } }));
  return <>
    {(done.length > 0 || tn.stage <= 2) && <div className="sub">Application: {done.length} of {p.steps.length} steps{done.length > 0 && done.length < p.steps.length && ` (${done.map(k => STEP_NAMES[k]).join(', ')})`}</div>}
    {a && <div className="sub">{[a.isStudent && 'Student', a.firstTimeRenting && 'First time renting', a.utilitiesHelp && 'Would like help with utilities'].filter(Boolean).join(' · ')}</div>}
    {tn.stage > 2 && t.tenancy.stage < 6 && (p.references || p.next === 'references') && <ReferenceForm x={p.references || {}} path={path} act={act} />}
    {tn.guarantor?.name && <div className="sub">Guarantor: {[tn.guarantor.name, tn.guarantor.email, tn.guarantor.phone].filter(Boolean).join(' · ')}</div>}
    {!tn.guarantor?.name && !g && tn.needsGuarantor && <div className="sub">Needs a guarantor</div>}
    {g && <div className="alert"><div><b>Suggested guarantor</b><div>{[g.title, g.firstName, g.lastName].filter(Boolean).join(' ')}</div><div className="sub">{[g.email, g.phone].filter(Boolean).join(' · ')}</div></div><span style={{ display: 'flex', gap: 8 }}><Button onClick={() => answer(true)}>Accept</Button><Button variant="outline" onClick={() => confirm('Refuse this guarantor? The tenant can then suggest someone else.') && answer(false)}>Refuse</Button></span></div>}
    {p.deleteRequestedAt && <div className="error">Asked for their account to be deleted on {fmtDate(p.deleteRequestedAt)}</div>}
  </>;
}

function RentReview({ t, act, reload }) {
  const [edit, setEdit] = useState(false), r = t.detail?.['rent-review'] || {}, now = r.currentRentReview, path = `/tenancies/${t.id}/rent-review`;
  return (
    <Card title="Rent reviews" extra={t.tenancy.stage === 6 && <Button onClick={() => setEdit(true)}>{now ? 'Change review' : 'Start a review'}</Button>}>
      <Field label="Rent now">{money(t.detail?.main?.monthlyRentalAmount)}</Field>
      {now ? <><Field label="New rent">{money(now.rent, false)} from {fmtDate(now.effectiveDate)}</Field><Field label="Started">{fmtDate(now.startedAt)} by {now.startedBy}</Field>
        <p style={{ display: 'flex', gap: 10 }}><Button disabled={now.effectiveDate > isoDay()} onClick={() => act(() => api(path + '/apply', { method: 'POST' }))}>Apply the new rent</Button><Button variant="ghost" onClick={() => confirm('Cancel this rent review?') && act(() => api(path, { method: 'DELETE' }))}>Cancel review</Button></p>
        {now.effectiveDate > isoDay() && <p className="muted">You can apply it from {fmtDate(now.effectiveDate)}. Until then the rent stays the same.</p>}</> : <Field label="Status">{t.tenancy.stage === 6 ? 'No review in progress' : 'Available once the tenancy is complete'}</Field>}
      <p className="muted">Give the tenants formal notice yourself: {site.agency.name}'s site does not send it. Check the notice period and how often the rent may go up.</p>
      <DataTable rows={(r.rentReviews || []).map((x, i) => ({ ...x, id: i })).reverse()} empty="No earlier reviews" columns={[{ key: 'd', title: 'From', render: x => fmtDate(x.effectiveDate) }, { key: 'o', title: 'Old rent', render: x => (x.previousRent != null ? money(x.previousRent, false) : '-') }, { key: 'n', title: 'New rent', render: x => (x.rent != null ? money(x.rent, false) : '-') }, { key: 'b', title: 'Applied by', render: x => x.appliedBy || '-' }]} />
      {edit && <Modal title={now ? 'Change review' : 'Start a rent review'} onClose={() => setEdit(false)}><Form initial={now || {}} fields={[{ name: 'rent', label: 'New monthly rent (£)', type: 'number', required: true }, { name: 'effectiveDate', label: 'New rent starts on', type: 'date', required: true }]} onSubmit={async v => { await api(path, { method: 'PUT', body: v }); setEdit(false); reload(); }} /></Modal>}
    </Card>
  );
}

const TTABS = [['overview', 'Overview'], ['details', 'Details'], ['documents', 'Documents'], ['rent-reviews', 'Rent Reviews']];

export function TenancyDetail() {
  const { id, tab = 'overview' } = useParams();
  const nav = useNavigate();
  const { data: t, error, reload } = useApi(`/tenancies/${id}/full`), [err, setErr] = useState(''), [contact, setContact] = useState(false);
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
        <NextStep t={t} act={act} onContact={() => setContact(true)} onAgreement={() => crud.add('tenancy_documents', { tenancyId: t.id, type: 'agreement' })} onSigning={() => act(() => api(`/tenancies/${id}`, { method: 'PUT', body: { stage: 5 } }))} />
        <div className="grid side">
          <Card title="Summary">
            <div className="kv"><div className="label">Address</div>{addr(t.property.address)}</div>
            <div className="kv"><div className="label">Added by</div>{addedBy(t, agents)}{m.addedBy?.at && `, ${fmtDate(m.addedBy.at)}`}</div>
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
                <button className="link" onClick={() => crud.edit('tenancies', t)}>Edit</button>
              </div>
            )) : <p className="muted">{x.tenants.length} tenant(s)</p>}
            {tenants.length > 0 && x.stage !== 6 && <Button variant="outline" onClick={() => setContact(true)}>{d.emails?.some(e => e.status === 'sent') ? 'Contact tenants again' : 'Contact tenants'}</Button>}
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
          <Card title="Tenancy" extra={<div style={{ display: 'flex', gap: 10 }}><Button variant="outline" onClick={() => crud.edit('tenancies', t)}>Edit tenancy</Button><Button variant="ghost" onClick={() => crud.del('tenancies', t)}>Delete</Button></div>}>
            <Field label="Tenancy ID">{x.id}</Field>
            <Field label="Type">{TENANCY_TYPES[x.type]}</Field>
            <Field label="Status"><Badge tone={x.stage === 6 ? 'green' : 'amber'}>{STAGES[x.stage]}</Badge></Field>
            <Field label="Start date">{fmtDate(x.startDate)}</Field>
            <Field label="Contract end date">{x.endDate && fmtDate(x.endDate)}</Field>
            <Field label="Tenancy end date">{x.tenancyEndDate && fmtDate(x.tenancyEndDate)}</Field>
            <Field label="Renewal">{x.isRenewal ? 'Yes' : 'No'}</Field>
            <Field label="Agreement template">{m.tenancyAgreementTemplateName}</Field>
            <Field label="Guide template">{m.tenancyGuideTemplateName}</Field>
            <Field label="Pets allowed">{m.petsAllowed == null ? null : m.petsAllowed ? 'Yes' : 'No'}</Field>
            <Field label="Standing order ref">{m.standingOrderReference}</Field>
          </Card>
          <Card title="Money">
            <Field label="Monthly rent">{money(m.monthlyRentalAmount)}</Field>
            <Field label="Annual rent">{money(m.annualRentalAmount)}</Field>
            <Field label="Move-in payment">{d.moveIn?.receivedAt && `Received ${fmtDate(d.moveIn.receivedAt)}, recorded by ${d.moveIn.receivedBy}`}</Field>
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
