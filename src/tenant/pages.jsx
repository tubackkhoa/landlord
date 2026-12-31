// Tenant portal pages (mirrors the original tenant account)
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FaClock, FaCheckCircle, FaChevronRight, FaWifi, FaExclamationCircle } from 'react-icons/fa';
import { Page, Card, Tabs, Button, Badge, Modal, DataTable, NotFound } from '../components/ui';
import { PLATFORM_NAME } from '../../shared/platform';
import { BILLS_HELP, hasFloors, HOME_TYPES } from '../../shared/application';
import { MoveInChecklist } from './MoveInChecklist';
import { useApi, api, fmtDate, money, TITLES } from '../lib/api';
import { ContactCard, FeedbackCard } from '../components/SiteInfo';
import { useSession } from '../auth/session';
import { PasswordRow } from '../components/PasswordRow';

// :t in the URL picks one of the signed-in tenant's own tenancies; pages without :t use the newest one
const useTenant = () => { const { t } = useParams(); return useApi('/tenant/me', { t }); };
const loading = error => (error ? <NotFound /> : null);
const write = (path, t, method, body) => api(`/tenant/${path}?t=${t}`, { method, body });
const gbp = n => '£' + (n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Runs a save and keeps its error message for display
function useSave() {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async fn => { setErr(''); setBusy(true); try { await fn(); return true; } catch (e) { setErr(e.message); return false; } finally { setBusy(false); } };
  return { save, busy, error: err && <p className="error" role="alert">{err}</p> };
}
const tAddr = a => [a?.line1, a?.line2, a?.line3, a?.postcode, a?.country].filter(Boolean).join(', ');

// "We're missing some important information" — shown until a phone number is saved
function MissingInfo({ me, reload }) {
  const [phone, setPhone] = useState('');
  const [closed, setClosed] = useState(false);
  const { save, busy, error } = useSave();
  if (closed || me.tenant.contactDetails.phone) return null;
  return (
    <Modal title="We’re missing some important information" onClose={() => setClosed(true)}>
      <div className="alert" style={{ marginTop: 0 }}><span><FaExclamationCircle color="#f0a43a" /> Provide the required information to continue with your tenancy application.</span></div>
      <label className="form" style={{ fontWeight: 600 }}>Phone number<input className="input" value={phone} onChange={e => setPhone(e.target.value)} /></label>
      <p className="muted">We will never use your information for marketing purposes unless you have previously given us permission to do so.</p>
      {error}
      <div style={{ textAlign: 'right' }}><Button disabled={!phone || busy} onClick={() => save(async () => { await write('phone', me.tenant.id, 'PUT', { phone }); reload(); })}>Save</Button></div>
    </Modal>
  );
}

export function TenantHome() {
  const { data: me, reload, error } = useTenant();
  if (!me) return loading(error);
  return (
    <Page>
      <Card title="My tenancy applications" className="narrow">
        {me.tenancies.map(x => (
          <div key={x.id}>
            <h3><Badge tone="green">•••</Badge> {+x.stage === 6 ? 'Complete' : 'In progress'}</h3>
            <div className="card" style={{ border: '2px solid var(--teal)' }}>
              <p className="muted">Start date: {fmtDate(x.start_date)}{x.end_date && ` · End date: ${fmtDate(x.end_date)}`}</p>
              <p style={{ fontSize: 18 }}>{[x.address1, x.address2, x.address3, x.postcode].filter(Boolean).map((l, i) => <span key={i}>{l}<br /></span>)}</p>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Documents and details on your tenancy.</span><Link to={`/tenant/${x.tenant_id}/tenancy-home/overview`}>View this tenancy</Link></div>
            </div>
          </div>
        ))}
      </Card>
      <MissingInfo me={me} reload={reload} />
    </Page>
  );
}

const STEPS = ['Application', 'Referencing', 'Sign', 'Pay', 'Complete'];
export const stepIndex = ({ tenancy, tenant: { stage, allSigned }, moveInMonies: m }) => (m?.shouldPay ? 3 : tenancy.stage === 6 ? 5 : stage <= 2 ? 0 : ![5, 7].includes(tenancy.stage) ? 1 : tenancy.stage === 5 || !allSigned ? 2 : 4); // 6 = complete, 5/7 = final signing

export function TenancyHome() {
  const { tab = 'overview' } = useParams();
  const { data: me, reload, error } = useTenant();
  const nav = useNavigate();
  const { data: bb } = useApi('/tenant/broadband');
  if (!me) return loading(error);
  const t = me.tenant.id, cur = stepIndex(me), docs = me.documents, pay = me.moveInMonies?.shouldPay;
  return (
    <Page>
      <h1>Hi {me.tenant.contactDetails.forename}, welcome to {PLATFORM_NAME}! 👋</h1>
      <Card>
        <div className="tenant-steps">
          {STEPS.map((s, i) => (
            <div key={s} className="tenant-step">
              <div><b style={{ fontWeight: i === cur ? 700 : 400 }}>{s}</b>{i === cur && <div className="muted"><FaClock /> In progress</div>}{i < cur && <div className="muted"><FaCheckCircle color="#5cb85c" /> Completed</div>}</div>
              {i < STEPS.length - 1 && <FaChevronRight />}
            </div>
          ))}
        </div>
        {me.next && <div className="alert"><div><b>Next: {me.next.title}</b><div className="muted">{me.next.text}</div></div><Button onClick={() => nav(me.next.to)}>Continue</Button></div>}
        {!me.next && cur === 0 && <div className="alert"><div><b>Complete your tenancy application</b></div><Button onClick={() => nav(`/tenant-application-preview/${t}`)}>Continue</Button></div>}
        {!me.next && cur === 1 && <p className="muted">{me.state.references?.passedAt ? 'Your references are accepted. Next, your agent prepares the tenancy agreement for you to sign.' : 'Your agent is checking your references. Next, you sign the tenancy agreement here.'}</p>}
        {me.waitingForAgreement && <p className="muted">Your agent is preparing the tenancy agreement. You can sign it here soon.</p>}
        {cur === 2 && me.tenant.allSigned && <p className="muted">You have signed. We are waiting for the others to sign.</p>}
        {cur === 4 && <p className="muted">Everyone has signed. Your agent completes the tenancy.</p>}
        {pay && me.next?.key !== 'pay' && <div className="alert"><div><b>Pay your move in monies</b></div><Button onClick={() => nav(`/tenant_contract_signed/${t}`)}>See how to pay</Button></div>}
      </Card>
      <Tabs items={[{ to: `/tenant/${t}/tenancy-home/overview`, label: 'Overview' }, { to: `/tenant/${t}/tenancy-home/documents`, label: 'Documents' }]} />
      {tab === 'overview' ? (
        <div className="grid side">
          <Card title="Summary">
            <div className="kv"><div className="label">Address</div>{tAddr(me.tenancy?.address)}</div>
            <div className="kv"><div className="label">Rent</div>{gbp(me.tenant.rent)}</div>
            <div className="kv"><div className="label">Start date</div>{fmtDate(me.summary?.startDate)}</div>
            {me.summary?.endDate && <div className="kv"><div className="label">End date</div>{fmtDate(me.summary.endDate)}</div>}
            {me.tenancy?.coTenants.length > 0 && <div className="kv"><div className="label">Living with</div>{me.tenancy.coTenants.join(', ')}</div>}
            {me.tenant.holdingDeposit > 0 && <div className="kv"><div className="label">Holding deposit</div>{gbp(me.tenant.holdingDeposit)}</div>}
            <div className="kv"><div className="label">Security deposit</div>{gbp(me.tenant.securityDeposit)}</div>
            {cur > 0 && <div className="kv"><div className="label">Your application</div><Link to={`/tenant-application-preview/${t}`}>View or edit</Link></div>}
            <div className="kv"><div className="label">Agent</div>{me.agent?.companyName}<div className="muted">{me.agent?.contactDetails?.fullname}</div></div>
            {(me.tenant.needsGuarantor || me.state.guarantor) && <div className="kv"><div className="label">Guarantor</div>{me.tenant.guarantorName || <Link to={`/provide-guarantor/${t}`}>{me.state.guarantor ? 'View guarantor request' : 'Provide a guarantor'}</Link>}</div>}
          </Card>
          <div>
            {bb?.length > 0 && <Card title={<><FaWifi /> Broadband deals</>} extra={<Link to={`/broadband/${t}`}>See deals</Link>}>
              <h2>Get your new place online before you move in</h2>
              <p>Compare speeds and prices from leading providers, and have it set up ready for day one.</p>
              <p className="muted">{bb.length} deals available from {[...new Set(bb.map(o => o.provider))].join(', ')}</p>
            </Card>}
          </div>
        </div>
      ) : (
        <Card title="Documents">
          <DataTable rows={docs} empty="No documents yet" columns={[
            { key: 'n', title: 'Document', render: r => <a href={r.url} target="_blank" rel="noreferrer">{r.name}</a> },
            { key: 't', title: 'Type', render: r => r.kind }]} />
        </Card>
      )}
      <MissingInfo me={me} reload={reload} />
    </Page>
  );
}

export function ActionCentre() {
  const { data: me, error, reload } = useTenant();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  if (!me) return loading(error);
  const ms = Math.max(0, new Date(me.summary?.startDate) - now);
  const parts = [[864e5, 'DAYS'], [36e5, 'HRS'], [6e4, 'MIN'], [1e3, 'SEC']].map(([u, l], i, a) => [String(Math.floor((i ? ms % a[i - 1][0] : ms) / u)).padStart(2, '0'), l]);
  return (
    <Page title="Your Action Centre" sub="All your tasks and reminders in one place.">
      <div className="grid side wide-first">
        <div><Card>
          {me.actions.length ? me.actions.map((a, i) => <p key={i}>{a.to ? <Link to={a.to}>{a.title}</Link> : a.title}</p>) : <>
            <h3>No actions right now</h3>
            <p className="muted">There are no tasks or reminders at the moment. We'll show your next steps here once they're ready. For a full summary of your tenancy, visit your <Link to={`/tenant/${me.tenant.id}/tenancy-home/overview`}>homepage</Link>.</p></>}
        </Card>
        {stepIndex(me) > 0 && <MoveInChecklist me={me} reload={reload} />}
        </div>
        <div>
          {me.summary?.startDate && <Card title="Move in countdown">{ms === 0 ? <p>Your tenancy started on {fmtDate(me.summary?.startDate)}.</p> : <div className="countdown">{parts.map(([v, l]) => <div key={l}><b>{v}</b><small>{l}</small></div>)}</div>}</Card>}
          <ContactCard /><FeedbackCard />
        </div>
      </div>
    </Page>
  );
}

const APP_STEPS = [
  ['yourDetails', 'Confirm contact details'], ['tenancyDocuments', 'Read the terms of your tenancy'], ['tenancyGuide', 'Read and sign your Tenancy Guide'],
  ['metadata', 'Help us get to know you'], ['marketingPreferences', 'Confirm your marketing preferences'],
];

const appSteps = me => APP_STEPS.filter(([k]) => me.steps.includes(k)); // the contract and guide only when the agent has added them

export function ApplicationPreview() {
  const { data: me, error } = useTenant();
  const nav = useNavigate();
  if (!me) return loading(error);
  const steps = appSteps(me), isDone = k => me.status[k]?.completed, left = steps.filter(([k]) => !isDone(k)).length, t = me.tenant.id;
  return (
    <Page>
      <Card className="narrow">
        <h1>{left ? (left < steps.length ? 'Continue your application' : 'Time to get started on your application') : 'Your application'}</h1>
        <p>{left ? "There are a few things you'll need to do to progress your tenancy application:" : 'You have completed every step.'}</p>
        <ul className="checks apply-list">{steps.map(([k, l]) => <li key={k} className={isDone(k) ? 'done' : 'todo'}><span>{l}</span>{isDone(k) && <Link to={`/tenant-application/${t}?step=${k}`} aria-label={`Edit: ${l}`}>Edit</Link>}</li>)}</ul>
        {left > 0 ? <Button onClick={() => nav(`/tenant-application/${t}`)}>{left < steps.length ? 'Continue' : 'Get started'}</Button> : <Button onClick={() => nav(`/tenant/${t}/tenancy-home/overview`)}>Go to my homepage</Button>}
      </Card>
    </Page>
  );
}

// 5-step application wizard; each step is saved to the tenant's state
export function Application() {
  const { data: me, error } = useTenant();
  const nav = useNavigate();
  const edit = useSearchParams()[0].get('step'), started = useRef(false); // ?step= changes one step that was completed before
  const [i, setI] = useState(0);
  const [v, setV] = useState({});
  const [opened, setOpened] = useState([]);
  const { save, busy, error: saveError } = useSave();
  // saved answers first, then what the agent already holds
  useEffect(() => { if (me) { if (!started.current) { started.current = true; const all = appSteps(me); setI(Math.max(0, all.findIndex(([k]) => (edit ? k === edit : !me.status[k]?.completed)))); } const { marketingPreferences, ...steps } = me.state.application; setV({ ...me.status.yourDetails?.latestDetails, ...Object.assign({}, ...Object.values(steps)), email: me.tenant.email, phoneNumber: me.tenant.contactDetails.phone, marketing: { ...me.marketing } }); } }, [me, edit]);
  if (!me) return loading(error);
  const steps = appSteps(me), [key, label] = steps[i], docsOf = type => me.documents.filter(d => d.type === type).slice(-1), wasOpened = d => opened.includes(d.id) || me.state.opened.includes(d.id);
  const docs = type => docsOf(type).map(d => <p key={d.id}><a href={d.url} target="_blank" rel="noreferrer" onClick={() => setOpened(o => [...o, d.id])}>Open {d.name}</a>{wasOpened(d) && <> <FaCheckCircle color="#5cb85c" title="Opened" /></>}</p>);
  const unread = (key === 'tenancyDocuments' ? ['terms', 'agreement'] : key === 'tenancyGuide' ? ['guide'] : []).flatMap(docsOf).some(d => !wasOpened(d));
  const set = k => e => setV({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const next = () => save(async () => {
    await write(`application/${key}`, me.tenant.id, 'PUT', key === 'marketingPreferences' ? v.marketing : v);
    if (edit) nav(`/tenant-application-preview/${me.tenant.id}`); else if (i < steps.length - 1) setI(i + 1); else nav(`/tenant-application-completed/${me.tenant.id}`);
  });
  const inp = (k, l, type = 'text') => <label key={k}>{l}<input className="input" type={type} value={v[k] ?? ''} onChange={set(k)} /></label>;
  const chk = (k, l) => <label key={k} className="check wide"><input type="checkbox" checked={!!v[k]} onChange={set(k)} /> {l}</label>;
  const radios = (k, question, options) => <fieldset key={k} className="wide choice"><legend>{question}</legend>{options.map(([value, l]) => <label key={l} className="check"><input type="radio" name={k} checked={v[k] === value} onChange={() => setV({ ...v, [k]: value })} /> {l}</label>)}</fieldset>, YES_NO = [[true, 'Yes'], [false, 'No']];
  const num = (k, l, min) => <label key={k}>{l}<input className="input" type="number" min={min} step="1" value={v[k] ?? ''} onChange={set(k)} /></label>;
  const answered = { yourDetails: v.confirmed && v.electronicDocuments, tenancyDocuments: v.reviewed && !unread, tenancyGuide: v.signature && !unread, metadata: [v.isStudent, v.firstTimeRenting, ...(hasFloors(v.propertyType) ? [v.aboveGroundFloor] : [])].every(x => typeof x === 'boolean') && v.propertyType && [v.bedrooms, v.occupants, v.households].every(x => x != null && x !== '') && v.utilitiesHelp in BILLS_HELP, marketingPreferences: true }[key];
  const mchk = (k, l) => <label key={k} className="check wide"><input type="checkbox" checked={!!v.marketing?.[k]} onChange={e => setV({ ...v, marketing: { ...v.marketing, [k]: e.target.checked } })} /> {l}</label>;
  return (
    <Page>
      <div className="steps">{steps.map(([k, l], n) => <div key={k} className={n === i ? 'active' : ''}><span>{n + 1}</span>{l}</div>)}</div>
      <Card title={label}>
        <div className="form-grid">
          {key === 'yourDetails' && [
            <label key="t">Title<select className="input" value={v.title || ''} onChange={set('title')}>{['', ...TITLES].map(o => <option key={o} value={o}>{o || 'Choose title'}</option>)}</select></label>,
            inp('firstName', 'First Name'), inp('lastName', 'Last Name'), <label key="email">Email<input className="input" type="email" value={v.email ?? ''} disabled title="This is the email you sign in with. Contact your agent to change it." /></label>, inp('phoneNumber', 'Phone Number', 'tel'),
            chk('confirmed', 'I confirm that the details above are correct'), chk('electronicDocuments', 'I agree to receive my tenancy documents electronically, by email and in this account')]}
          {key === 'tenancyDocuments' && <div style={{ gridColumn: '1/-1' }}>
            <p>Please read the terms of your tenancy before continuing. You sign the agreement later.</p>{docs('terms')}{docs('agreement')}
            {unread && <p className="muted">Open every document above before you confirm.</p>}{chk('reviewed', 'I have read these terms')}</div>}
          {key === 'tenancyGuide' && <div style={{ gridColumn: '1/-1' }}>
            <p>The Tenancy Guide explains how your tenancy works. Type your full name to sign it.</p>{docs('guide')}{unread && <p className="muted">Open the guide before you sign.</p>}{inp('signature', 'Signature (full name)')}</div>}
          {key === 'metadata' && [radios('isStudent', 'Are you a full-time student?', YES_NO), radios('firstTimeRenting', 'Is this your first time renting?', YES_NO),
            <label key="pt">What type of property are you moving into?<select className="input" value={HOME_TYPES.includes(v.propertyType) ? v.propertyType : ''} onChange={set('propertyType')}>{['', ...HOME_TYPES].map(o => <option key={o} value={o}>{o || 'Choose a type'}</option>)}</select></label>, num('bedrooms', 'How many bedrooms does it have?', 0),
            hasFloors(v.propertyType) && radios('aboveGroundFloor', 'Is it above the ground floor?', YES_NO),
            num('occupants', 'How many people will live there, with you?', 1), num('households', 'How many separate households are they?', 1), <p key="h" className="muted wide">A household is one person, a couple or a family. Friends who share a home are separate households.</p>,
            radios('utilitiesHelp', 'Would you like help managing your bills?', Object.entries(BILLS_HELP))]}
          {key === 'marketingPreferences' && [<p key="p" style={{ gridColumn: '1/-1' }}>How would you like to hear about offers relevant to your move?</p>, mchk('email', 'Email'), mchk('sms', 'Text message'), mchk('phone', 'Phone')]}
        </div>
        {saveError}
        <p style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          {edit ? <Button variant="ghost" onClick={() => nav(`/tenant-application-preview/${me.tenant.id}`)}>Cancel</Button> : i > 0 && <Button variant="ghost" onClick={() => setI(i - 1)}>Back</Button>}
          <Button disabled={!answered || busy} onClick={next}>{edit ? 'Save' : i < steps.length - 1 ? 'Save and continue' : 'Submit'}</Button>
        </p>
      </Card>
    </Page>
  );
}

export function ApplicationCompleted() {
  const { data: me, error } = useTenant();
  if (!me) return loading(error);
  return (
    <Page><Card className="narrow promo">
      <h1>You've completed your first step</h1>
      <p>{me.next ? <>Next: <b>{me.next.title}</b>. {me.next.text}</> : 'Your agent has what they need for now. Your homepage shows the next step when it is ready.'}</p>
      <p className="muted">You can access your account at any time to complete any outstanding actions. In the meantime, if you have any questions, please contact your agent.</p>
      <p style={{ display: 'flex', gap: 10 }}>{me.next && <Link to={me.next.to}><Button>Continue</Button></Link>}<Link to={`/tenant/${me.tenant.id}/tenancy-home/overview`}><Button variant={me.next ? 'ghost' : 'primary'}>Go to my homepage</Button></Link></p>
    </Card></Page>
  );
}

// The agreement: read it, then sign by typing your name
// The Tenancy Guide was changed after the application
export function SignGuide() {
  const { data: me, error, reload } = useTenant(), [name, setName] = useState(''), { save, busy, error: saveError } = useSave(); if (!me) return loading(error);
  const t = me.tenant, full = t.contactDetails.fullname, doc = me.documents.findLast(d => d.type === 'guide'), plain = s => (s || '').trim().replace(/\s+/g, ' ').toLowerCase(), home = <Link to={`/tenant/${t.id}/tenancy-home/overview`}>Go to my homepage</Link>;
  return (
    <Page title="The new Tenancy Guide" sub={tAddr(me.tenancy?.address)}><Card className="narrow">
      {doc && <p><a className="btn outline" href={doc.url} target="_blank" rel="noreferrer">Open {doc.name}</a></p>}
      {!me.guideToSign ? <p>There is no new guide to sign. {home}</p> : <form className="form" onSubmit={e => { e.preventDefault(); save(async () => { await write('guide', t.id, 'POST', { name, fileId: me.guideToSign }); reload(); }); }}>
        <p>By typing your full name below you confirm that you have read the guide.</p><label>Type your full name ({full})<input className="input" required value={name} onChange={e => setName(e.target.value)} /></label>{saveError}<Button type="submit" disabled={busy || plain(name) !== plain(full)}>Sign guide</Button></form>}
    </Card></Page>
  );
}

export function SignAgreement() {
  const { data: me, error, reload } = useTenant();
  const [name, setName] = useState('');
  const { save, busy, error: saveError } = useSave();
  if (!me) return loading(error);
  const t = me.tenant, full = t.contactDetails.fullname, doc = me.documents.findLast(d => d.type === 'agreement'), plain = s => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return (
    <Page title="Sign your tenancy agreement" sub={tAddr(me.tenancy?.address)}><Card className="narrow">
      {doc && <p><a className="btn outline" href={doc.url} target="_blank" rel="noreferrer">Open {doc.name}</a></p>}
      {t.allSigned ? <p><FaCheckCircle color="#5cb85c" /> You have signed this agreement{t.signedAt && ` on ${fmtDate(t.signedAt)}`}. <Link to={`/tenant/${t.id}/tenancy-home/overview`}>Go to my homepage</Link></p>
        : !me.canSign ? <p>This agreement is not ready for your signature yet. <Link to={`/tenant/${t.id}/tenancy-home/overview`}>Go to my homepage</Link></p>
          : <form className="form" onSubmit={e => { e.preventDefault(); save(async () => { await write('sign', t.id, 'POST', { name, fileId: doc.id }); reload(); }); }}>
            <p>By typing your full name below you confirm that you have read the tenancy agreement and agree to its terms.</p>
            <label>Type your full name ({full})<input className="input" required value={name} onChange={e => setName(e.target.value)} /></label>
            {saveError}<Button type="submit" disabled={busy || plain(name) !== plain(full)}>Sign agreement</Button></form>}
    </Card></Page>
  );
}

export function FinalSteps({ active = 'Pay' }) {
  const { data: offers } = useApi('/tenant/broadband');
  const { data: me, error } = useTenant();
  if (!me) return loading(error);
  const FINAL = [['Sign'], ['Pay'], ...(offers?.length ? [['Broadband']] : [])], idx = FINAL.findIndex(f => f[0] === active);
  return (
    <div className="tenant-steps" style={{ marginBottom: 20 }}>
      {FINAL.map(([s], i) => <div key={s} className="tenant-step"><div><b style={{ fontWeight: i === idx ? 700 : 400 }}>{s}</b><div className="muted">{i < idx ? <><FaCheckCircle color="#5cb85c" /> Completed</> : i === idx ? <><FaClock /> In progress</> : ''}</div></div>{i < FINAL.length - 1 && <FaChevronRight />}</div>)}
    </div>
  );
}

export function ContractSigned() {
  const { data: me, error, reload } = useTenant(), back = useSearchParams()[0].get('payment') === 'back', { t } = useParams();
  const nav = useNavigate(), { save, busy, error: saveError } = useSave(), [checked, setChecked] = useState(!back);
  useEffect(() => { if (back) write('pay/check', t, 'POST').catch(() => {}).finally(() => { setChecked(true); reload(); }); }, [back, t, reload]);
  if (!me) return loading(error);
  const mim = me.moveInMonies || {}, bank = mim.openBankingDetails || {}, parts = mim.parts, home = `/tenant/${me.tenant.id}/tenancy-home/overview`;
  return (
    <Page title="Final steps">
      <Card><FinalSteps active="Pay" /></Card>
      <Card title={mim.shouldPay ? 'Pay your move in monies' : 'Nothing to pay'}>
        {parts ? <>
          <div className="kv"><div className="label">First rent payment</div>{gbp(parts.rent)}</div>{parts.dueOn && <div className="kv"><div className="label">Pay the rent by</div>{fmtDate(parts.dueOn)}</div>}<div className="kv"><div className="label">Security deposit</div>{gbp(parts.deposit)}</div>
          {parts.holding > 0 && <div className="kv"><div className="label">Holding deposit already paid</div>−{gbp(parts.holding)}</div>}
          <div className="kv"><div className="label">Total{me.tenancy.coTenants.length > 0 && ' for all tenants together'}</div><b>{gbp(parts.total)}</b></div>
          {!checked ? <p role="status">Checking your payment…</p> : mim.processing ? <p role="status"><b>Your payment is on its way.</b> The bank has not confirmed it yet. You don't have to pay again.</p> : <>
          {back && <p role="status">We have not received an online payment yet. If you paid just now, open this page again in a few minutes before you try again.</p>}
          {mim.online && <><p><Button disabled={busy} onClick={() => save(async () => { const { url } = await write('pay', t, 'POST'); window.location.assign(url); await new Promise(() => {}); })}>{busy ? 'Opening…' : `Pay ${gbp(parts.total)} online`}</Button></p>{saveError}<p className="muted">You pay on Stripe's secure page. Or pay by bank transfer:</p></>}
          {bank.accountNumber ? <div className="kv"><div className="label">Pay to</div>{bank.accountName}<div>Account {bank.accountNumber} · Sort code {bank.sortCode}</div></div> : <p>Your agent will tell you which account to pay.</p>}
          <div className="kv"><div className="label">Payment reference</div><b>{bank.paymentReference}</b></div>
          <p className="muted">Pay by bank transfer. This page changes when your agent has received it. If anyone sends you other bank details, call your agent before you pay.</p></>}
        </> : mim.shouldPay ? <p>{mim.amountOutstanding > 0 && <>Amount due: <b>{gbp(mim.amountOutstanding)}</b>. </>}Payment reference: <b>{mim.openBankingDetails?.paymentReference}</b>{mim.openBankingDetails?.accountName ? <> to {mim.openBankingDetails.accountName}</> : '. Your agent will confirm the account to pay.'}</p> : <p>You have no outstanding payments.</p>}
        <Button onClick={() => nav(home)}>Go to my homepage</Button>
      </Card>
    </Page>
  );
}

export function Broadband() {
  const { data: offers } = useApi('/tenant/broadband');
  const { data: me, error } = useTenant();
  const [all, setAll] = useState(false);
  if (!offers || !me) return loading(error);
  if (!offers.length) return <Page title="Broadband deals"><Card><p>There are no broadband deals at the moment.</p><Link to={`/tenant/${me.tenant.id}/tenancy-home/overview`}>Go to my homepage</Link></Card></Page>;
  const days = Math.ceil((new Date(me.summary?.startDate) - Date.now()) / 864e5);
  const byPrice = [...offers].sort((a, b) => a.monthlyCost.amount - b.monthlyCost.amount);
  const shown = all ? byPrice : [byPrice[0], [...offers].sort((a, b) => b.speed - a.speed)[0]].filter(Boolean);
  return (
    <Page>
      <Card><FinalSteps active="Broadband" /></Card>
      <h1>Broadband deals</h1>
      <p>{days > 0 && `Your move-in date is in ${days} days. `}Most providers need 2-3 weeks to set up - book now so you're connected from day one.</p>
      <div className="grid c2">
        {shown.map((o, i) => (
          <Card key={o.id} title={!all ? (i === 0 ? 'Best price' : 'Best speed') : o.provider}>
            <h3>{o.name}</h3>
            <p><b style={{ fontSize: 26 }}>{money(o.monthlyCost)}</b> per month · <b>{o.speed}Mb</b> avg. speed · <b>{o.contractPeriod} month</b> contract</p>
            <p className="muted">{o.description}</p>
            <ul className="checks">{(o.extraData?.keyPoints || []).map(k => <li key={k}>{k}</li>)}</ul>
            <a href={o.link} target="_blank" rel="noreferrer"><Button>See deal</Button></a>
          </Card>
        ))}
      </div>
      <p style={{ display: 'flex', gap: 10 }}>{!all && <Button variant="outline" onClick={() => setAll(true)}>See all broadband deals</Button>}<Link to={`/tenant/${me.tenant.id}/tenancy-home/overview`}><Button variant="ghost">I'll set this up later</Button></Link></p>
    </Page>
  );
}

export function ProvideGuarantor() {
  const { data: me, reload, error } = useTenant();
  const [v, setV] = useState({});
  const [edit, setEdit] = useState(false);
  const { save, busy, error: saveError } = useSave();
  if (!me) return loading(error);
  const g = me.state.guarantor, t = me.tenant.id;
  const same = (v.email || '').trim().toLowerCase() === me.tenant.email.toLowerCase();
  const submit = e => { e.preventDefault(); save(async () => { await write('guarantor', t, g ? 'PUT' : 'POST', v); setEdit(false); reload(); }); };
  const remove = () => confirm('Withdraw this guarantor request?') && save(async () => { await write('guarantor', t, 'DELETE'); setV({}); setEdit(false); reload(); });
  return (
    <Page><Card title="Guarantor request form" className="narrow">
      {me.tenant.guarantorName && <p>Your agent already has a guarantor for this tenancy: <b>{me.tenant.guarantorName}</b>.</p>}
      {g && !edit ? <>
        <p><FaCheckCircle color="#5cb85c" /> Request sent to {g.firstName} {g.lastName} ({g.email}) on {fmtDate(g.requestedAt)}.</p>
        {saveError}
        <p style={{ display: 'flex', gap: 10 }}><Button variant="outline" onClick={() => { setV(g); setEdit(true); }}>Edit</Button><Button variant="ghost" disabled={busy} onClick={remove}>Withdraw request</Button></p>
      </> : !me.tenant.guarantorName && (
        <form className="form" onSubmit={submit}>
          <label>Title<select className="input" value={v.title || ''} onChange={e => setV({ ...v, title: e.target.value })}>{['', ...TITLES].map(o => <option key={o} value={o}>{o || 'Choose title'}</option>)}</select></label>
          {[['firstName', 'First name'], ['lastName', 'Last name'], ['email', 'Email (this should not be the same email address as the tenant)'], ['phone', 'Phone number']].map(([k, l]) =>
            <label key={k}>{l}<input className="input" required={k !== 'phone'} type={k === 'email' ? 'email' : 'text'} value={v[k] || ''} onChange={e => setV({ ...v, [k]: e.target.value })} /></label>)}
          {same && <p className="error">Your guarantor needs a different email address from yours.</p>}
          {saveError}
          <p style={{ display: 'flex', gap: 10 }}><Button type="submit" disabled={same || busy}>{g ? 'Save changes' : 'Submit'}</Button>{g && <Button type="button" variant="ghost" onClick={() => setEdit(false)}>Cancel</Button>}</p>
        </form>)}
    </Card></Page>
  );
}

export function TenantSettings() {
  const { data: me, reload, error } = useTenant();
  const { logout } = useSession();
  const nav = useNavigate();
  const [mk, setMk] = useState(false);
  const [ph, setPh] = useState(null);
  const { save, busy, error: saveError } = useSave();
  if (!me) return loading(error);
  return (
    <Page title="My Account">
      <Card>
        <div className="reminder"><span><b style={{ width: 'auto' }}>Contact details</b><div className="muted">{me.tenant.contactDetails.fullname} · {me.tenant.email} · {me.tenant.contactDetails.phone || 'No phone number'}</div></span><Button variant="outline" onClick={() => setPh(me.tenant.contactDetails.phone || '')}>Change phone</Button></div>
        <PasswordRow />
        <div className="reminder"><span><b>Marketing preferences</b><div className="muted">Set and update your marketing preferences</div></span><Button variant="outline" onClick={() => setMk(true)}>Update</Button></div>
        <div className="reminder"><span><b>Logout</b><div className="muted">Sign out of your account</div></span><Button variant="outline" onClick={async () => { await logout(); nav('/sign-in'); }}>Logout</Button></div>
        <div className="reminder"><span><b>Delete account</b><div className="muted">Submit a request to permanently delete your account and all associated data.</div></span>
          {me.state.deleteRequestedAt
            ? <><Badge tone="amber">Requested {fmtDate(me.state.deleteRequestedAt)}</Badge><Button variant="outline" disabled={busy} onClick={() => save(async () => { await write('delete-request', me.tenant.id, 'DELETE'); reload(); })}>Cancel request</Button></>
            : <Button variant="outline" disabled={busy} onClick={() => confirm('Request account deletion?') && save(async () => { await write('delete-request', me.tenant.id, 'POST'); reload(); })}>Request account deletion</Button>}</div>
        {!mk && ph == null && saveError}
      </Card>
      {ph != null && <Modal title="Phone number" onClose={() => setPh(null)}>
        <form className="form" onSubmit={e => { e.preventDefault(); save(async () => { await write('phone', me.tenant.id, 'PUT', { phone: ph }); setPh(null); reload(); }); }}>
          <label>Phone number<input className="input" type="tel" required value={ph} onChange={e => setPh(e.target.value)} /></label>
          <p className="muted">You sign in with your email address, so only your agent can change it.</p>
          {saveError}<Button type="submit" disabled={busy}>Save</Button>
        </form>
      </Modal>}
      {mk && <Modal title="Marketing preferences" onClose={() => setMk(false)}>
        <MarketingForm initial={me.marketing} onSave={v => save(async () => { await write('marketing', me.tenant.id, 'PUT', v); setMk(false); reload(); })} />{saveError}
      </Modal>}
    </Page>
  );
}
function MarketingForm({ initial, onSave }) {
  const [v, setV] = useState(initial || {});
  return <div className="form">{['email', 'sms', 'phone'].map(k => <label key={k} className="check"><input type="checkbox" checked={!!v[k]} onChange={e => setV({ ...v, [k]: e.target.checked })} /> {k.toUpperCase()}</label>)}<Button onClick={() => onSave(v)}>Save</Button></div>;
}
