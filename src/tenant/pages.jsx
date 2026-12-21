// Tenant portal pages (mirrors the original tenant account)
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FaClock, FaCheckCircle, FaChevronRight, FaWifi, FaExclamationCircle } from 'react-icons/fa';
import { Page, Card, Tabs, Button, Badge, Modal, DataTable } from '../components/ui';
import { useApi, api, fmtDate, money, addr } from '../lib/api';
import { useSession } from '../auth/session';

const useTenant = () => useApi('/tenant/me');
const tAddr = a => [a?.line1, a?.line2, a?.line3, a?.postcode, a?.country].filter(Boolean).join(', ');

// "We're missing some important information" — shown until a phone number is saved
function MissingInfo({ me, reload }) {
  const [phone, setPhone] = useState('');
  const [closed, setClosed] = useState(false);
  if (closed || me.tenant.contactDetails.phone) return null;
  return (
    <Modal title="We’re missing some important information" onClose={() => setClosed(true)}>
      <div className="alert" style={{ marginTop: 0 }}><span><FaExclamationCircle color="#f0a43a" /> Provide the required information to continue with your tenancy application.</span></div>
      <label className="form" style={{ fontWeight: 600 }}>Phone number<input className="input" value={phone} onChange={e => setPhone(e.target.value)} /></label>
      <p className="muted">We will never use your information for marketing purposes unless you have previously given us permission to do so.</p>
      <div style={{ textAlign: 'right' }}><Button disabled={!phone} onClick={async () => { await api('/tenant/phone', { method: 'PUT', body: { phone } }); reload(); }}>Save</Button></div>
    </Modal>
  );
}

export function TenantHome() {
  const { data: me, reload } = useTenant();
  if (!me) return null;
  const t = me.tenant.id;
  return (
    <Page>
      <Card title="My tenancy applications" className="narrow">
        {me.tenancies.map(x => (
          <div key={x.id}>
            <h3><Badge tone="green">•••</Badge> {+x.stage >= 6 ? 'Complete' : 'In progress'}</h3>
            <div className="card" style={{ border: '2px solid var(--teal)' }}>
              <p className="muted">Start date: {fmtDate(me.summary?.startDate)}</p>
              <p style={{ fontSize: 18 }}>{x.address1}<br />{x.address2}<br />{x.address3}<br />{x.postcode}</p>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Documents and details on your tenancy.</span><Link to={`/tenant/${t}/tenancy-home/overview`}>View this tenancy</Link></div>
            </div>
          </div>
        ))}
      </Card>
      <MissingInfo me={me} reload={reload} />
    </Page>
  );
}

const STEPS = ['Holding Deposit', 'Referencing', 'Sign', 'Pay'];
const stepIndex = stage => (stage <= 2 ? 0 : stage <= 4 ? 1 : stage === 5 ? 2 : 3);

export function TenancyHome() {
  const { tab = 'overview' } = useParams();
  const { data: me, reload } = useTenant();
  const nav = useNavigate();
  const { data: bb } = useApi('/tenant/broadband');
  if (!me) return null;
  const t = me.tenant.id, cur = stepIndex(me.tenant.stage), files = me.files || {};
  return (
    <Page>
      <h1>Hi {me.tenant.contactDetails.forename}, welcome to Goodlord! 👋</h1>
      <Card>
        <div className="tenant-steps">
          {STEPS.map((s, i) => (
            <div key={s} className="tenant-step">
              <div><b style={{ fontWeight: i === cur ? 700 : 400 }}>{s}</b>{i === cur && <div className="muted"><FaClock /> In progress</div>}{i < cur && <div className="muted"><FaCheckCircle color="#5cb85c" /> Completed</div>}</div>
              {i < STEPS.length - 1 && <FaChevronRight />}
            </div>
          ))}
        </div>
        <div className="alert" style={{ borderColor: 'var(--line)' }}>
          <div><b>Continue your tenancy application</b><div className="muted">There are a few things you need to do to progress your tenancy application.</div></div>
          <Button onClick={() => nav(`/tenant-application-preview/${t}`)}>Continue tenancy application</Button>
        </div>
      </Card>
      <Tabs items={[{ to: `/tenant/${t}/tenancy-home/overview`, label: 'Overview' }, { to: `/tenant/${t}/tenancy-home/documents`, label: 'Documents' }]} />
      {tab === 'overview' ? (
        <div className="grid side">
          <Card title="Summary">
            <div className="kv"><div className="label">Address</div>{tAddr(me.tenancy?.address)}</div>
            <div className="kv"><div className="label">Rent</div>£{me.tenant.rent.toFixed(2)}</div>
            <div className="kv"><div className="label">Start date</div>{fmtDate(me.summary?.startDate)}</div>
            <div className="kv"><div className="label">Holding deposit</div>£{me.tenant.holdingDeposit.toFixed(2)}</div>
            <div className="kv"><div className="label">Security deposit</div>£{me.tenant.securityDeposit.toFixed(2)}</div>
            <div className="kv"><div className="label">Agent</div>{me.agent?.companyName}<div className="muted">{me.agent?.contactDetails?.fullname}</div></div>
            <h3>Most read guides</h3>
            {['How Goodlord keeps your data secure', 'What is Open Banking?', 'How to pay move in monies via bank transfer', 'How do I sign my contract through Goodlord?'].map(g => <p key={g}><a href="https://tenanthelp.goodlord.co/" target="_blank" rel="noreferrer">{g}</a></p>)}
          </Card>
          <div>
            <Card className="promo-banner"><b>Set up your bills in one go — energy, broadband and more.</b>
              <ul className="checks"><li>One form instead of five</li><li>Saves you up to 7 hours of research, forms and calls</li><li>Everything ready for day one</li></ul></Card>
            <Card title={<><FaWifi /> Broadband deals</>} extra={<Link to={`/broadband/${t}`}>See deals</Link>}>
              <h2>Get your new place online before you move in</h2>
              <p>Compare speeds and prices from leading providers, and have it set up ready for day one.</p>
              <div style={{ display: 'flex', gap: 8 }}><Badge tone="blue">Up to £100 voucher</Badge><Badge tone="blue">Speeds to suit your needs</Badge></div>
              <p className="muted">{(bb || []).length} deals available from {[...new Set((bb || []).map(o => o.provider))].join(', ')}</p>
            </Card>
          </div>
        </div>
      ) : (
        <Card title="Documents">
          <DataTable rows={Object.entries(files).filter(([, v]) => v).map(([k, v]) => ({ id: k, k, v }))} empty="No documents yet" columns={[
            { key: 'n', title: 'Document', render: r => r.k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()) },
            { key: 'v', title: '', render: r => <a href={r.v} target="_blank" rel="noreferrer">View</a> }]} />
        </Card>
      )}
      <MissingInfo me={me} reload={reload} />
    </Page>
  );
}

export function ActionCentre() {
  const { data: me } = useTenant();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  if (!me) return null;
  const ms = Math.max(0, new Date(me.summary?.startDate) - now);
  const parts = [[864e5, 'DAYS'], [36e5, 'HRS'], [6e4, 'MIN'], [1e3, 'SEC']].map(([u, l], i, a) => [String(Math.floor((i ? ms % a[i - 1][0] : ms) / u)).padStart(2, '0'), l]);
  return (
    <Page title="Your Action Centre" sub="All your tasks and reminders in one place.">
      <div className="grid side">
        <Card>
          {me.actions.length ? me.actions.map((a, i) => <p key={i}>{a.title || JSON.stringify(a)}</p>) : <>
            <h3>No actions right now</h3>
            <p className="muted">There are no tasks or reminders at the moment. We'll show your next steps here once they're ready. For a full summary of your tenancy, visit your <Link to={`/tenant/${me.tenant.id}/tenancy-home/overview`}>homepage</Link>.</p></>}
        </Card>
        <div>
          <Card title="Move in countdown"><div className="countdown">{parts.map(([v, l]) => <div key={l}><b>{v}</b><small>{l}</small></div>)}</div></Card>
          <Card title="Need help?"><p>Find answers to commonly asked questions about your tenancy.</p><a href="https://tenanthelp.goodlord.co/" target="_blank" rel="noreferrer"><Button variant="outline">View help articles</Button></a></Card>
          <Card title="Feedback"><p>We'd love your feedback so we can continue to build the best renting experience in the world.</p><Button variant="outline">Give feedback</Button></Card>
        </div>
      </div>
    </Page>
  );
}

const APP_STEPS = [
  ['yourDetails', 'Confirm contact details'], ['tenancyDocuments', 'Review your draft Rental Contract'], ['tenancyGuide', 'View and sign your Tenancy Guide'],
  ['metadata', 'Help us get to know you'], ['marketingPreferences', 'Confirm your marketing preferences'],
];

export function ApplicationPreview() {
  const { data: me } = useTenant();
  const nav = useNavigate();
  if (!me) return null;
  return (
    <Page>
      <Card className="narrow">
        <h1>Time to get started on your application</h1>
        <p>There are a few things you'll need to do to progress your tenancy application:</p>
        <ul className="checks">{APP_STEPS.map(([k, l]) => <li key={k} className={me.status[k]?.completed ? 'done' : ''}>{l}</li>)}</ul>
        <Button onClick={() => nav(`/tenant-application/${me.tenant.id}`)}>Get started</Button>
        <p><a href="https://www.goodlord.co/tenants" target="_blank" rel="noreferrer">Find out more about Goodlord</a></p>
      </Card>
    </Page>
  );
}

// 5-step application wizard; each step is saved to the tenant's state
export function Application() {
  const { data: me, reload } = useTenant();
  const nav = useNavigate();
  const [i, setI] = useState(0);
  const [v, setV] = useState({});
  useEffect(() => { if (me) setV({ email: me.tenant.email, ...me.status.yourDetails?.latestDetails, phoneNumber: me.tenant.contactDetails.phone, marketing: { ...me.marketing } }); }, [me]);
  if (!me) return null;
  const [key, label] = APP_STEPS[i];
  const set = k => e => setV({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    await api(`/tenant/application/${key}`, { method: 'PUT', body: v });
    if (key === 'marketingPreferences') await api('/tenant/marketing', { method: 'PUT', body: { sms: !!v.marketing?.sms, phone: !!v.marketing?.phone, email: !!v.marketing?.email } });
    if (key === 'yourDetails' && v.phoneNumber) await api('/tenant/phone', { method: 'PUT', body: { phone: v.phoneNumber } });
    if (i < APP_STEPS.length - 1) setI(i + 1); else { reload(); nav(`/tenant-application-completed/${me.tenant.id}`); }
  };
  const inp = (k, l, type = 'text') => <label key={k}>{l}<input className="input" type={type} value={v[k] ?? ''} onChange={set(k)} /></label>;
  const chk = (k, l) => <label key={k} style={{ flexDirection: 'row', gap: 10 }}><input type="checkbox" checked={!!v[k]} onChange={set(k)} /> {l}</label>;
  const mchk = (k, l) => <label key={k} style={{ flexDirection: 'row', gap: 10 }}><input type="checkbox" checked={!!v.marketing?.[k]} onChange={e => setV({ ...v, marketing: { ...v.marketing, [k]: e.target.checked } })} /> {l}</label>;
  return (
    <Page>
      <div className="steps">{APP_STEPS.map(([k, l], n) => <div key={k} className={n === i ? 'active' : ''}><span>{n + 1}</span>{l}</div>)}</div>
      <Card title={label}>
        <div className="form-grid">
          {key === 'yourDetails' && [
            <label key="t">Title<select className="input" value={v.title || ''} onChange={set('title')}>{['Mr', 'Mrs', 'Ms', 'Miss', 'Dr'].map(o => <option key={o}>{o}</option>)}</select></label>,
            inp('firstName', 'First Name'), inp('lastName', 'Last Name'), inp('email', 'Email', 'email'), inp('phoneNumber', 'Phone Number', 'tel')]}
          {key === 'tenancyDocuments' && <div style={{ gridColumn: '1/-1' }}>
            <p>Please review your draft Rental Contract before continuing.</p>
            {me.files?.draftContract && <p><a href={me.files.draftContract} target="_blank" rel="noreferrer">Open draft Rental Contract</a></p>}
            {chk('reviewed', 'I have read and reviewed my draft Rental Contract')}</div>}
          {key === 'tenancyGuide' && <div style={{ gridColumn: '1/-1' }}>
            <p>The Tenancy Guide explains how your tenancy works. Type your full name to sign it.</p>{inp('signature', 'Signature (full name)')}</div>}
          {key === 'metadata' && [chk('isStudent', 'I am a student'), chk('firstTimeRenting', 'This is my first time renting'), chk('utilitiesHelp', 'I would like help setting up my utilities'),
            <label key="pt">Property type<select className="input" value={v.propertyType || ''} onChange={set('propertyType')}>{['', 'Flat', 'House', 'Studio', 'Room'].map(o => <option key={o}>{o}</option>)}</select></label>,
            inp('bedrooms', 'Bedrooms', 'number')]}
          {key === 'marketingPreferences' && [<p key="p" style={{ gridColumn: '1/-1' }}>How would you like to hear about offers relevant to your move?</p>, mchk('email', 'Email'), mchk('sms', 'SMS'), mchk('phone', 'Phone')]}
        </div>
        <p style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          {i > 0 && <Button variant="ghost" onClick={() => setI(i - 1)}>Back</Button>}
          <Button disabled={(key === 'tenancyDocuments' && !v.reviewed) || (key === 'tenancyGuide' && !v.signature)} onClick={save}>{i < APP_STEPS.length - 1 ? 'Save and continue' : 'Submit'}</Button>
        </p>
      </Card>
    </Page>
  );
}

export function ApplicationCompleted() {
  const { session } = useSession();
  return (
    <Page><Card className="narrow promo">
      <h1>You've completed your first step</h1>
      <p>We'll be in touch shortly to get you started on the next steps in the process.</p>
      <p className="muted">You can access your Goodlord account at any time to complete any outstanding actions. In the meantime, if you have any questions, please contact your agent.</p>
      <Link to={`/tenant/${session.user.id}/tenancy-home/overview`}><Button>Go to my homepage</Button></Link>
    </Card></Page>
  );
}

const FINAL = [['Sign', 'complete'], ['Setup utilities', 'complete'], ['Pay', 'current'], ['Broadband', '']];
export function FinalSteps({ active = 'Pay' }) {
  const { data: me } = useTenant();
  const nav = useNavigate();
  if (!me) return null;
  const idx = FINAL.findIndex(f => f[0] === active);
  return (
    <div className="tenant-steps" style={{ marginBottom: 20 }}>
      {FINAL.map(([s], i) => <div key={s} className="tenant-step"><div><b style={{ fontWeight: i === idx ? 700 : 400 }}>{s}</b><div className="muted">{i < idx ? <><FaCheckCircle color="#5cb85c" /> Completed</> : i === idx ? <><FaClock /> In progress</> : ''}</div></div>{i < FINAL.length - 1 && <FaChevronRight />}</div>)}
    </div>
  );
}

export function ContractSigned() {
  const { data: me } = useTenant();
  const nav = useNavigate();
  if (!me) return null;
  const mim = me.moveInMonies || {};
  return (
    <Page title="Final steps">
      <Card><FinalSteps active="Pay" /></Card>
      <Card title={mim.shouldPay ? 'Pay your move in monies' : 'Nothing to pay'}>
        {mim.shouldPay ? <p>Payment reference: <b>{mim.openBankingDetails?.paymentReference}</b> to {mim.openBankingDetails?.accountName}</p> : <p>You have no outstanding payments.</p>}
        <Button onClick={() => nav(`/broadband/${me.tenant.id}`)}>Next</Button>
      </Card>
    </Page>
  );
}

export function Broadband() {
  const { data: offers } = useApi('/tenant/broadband');
  const { data: me } = useTenant();
  const [all, setAll] = useState(false);
  if (!offers || !me) return null;
  const days = Math.ceil((new Date(me.summary?.startDate) - Date.now()) / 864e5);
  const byPrice = [...offers].sort((a, b) => a.monthlyCost.amount - b.monthlyCost.amount);
  const shown = all ? byPrice : [byPrice[0], [...offers].sort((a, b) => b.speed - a.speed)[0]].filter(Boolean);
  return (
    <Page>
      <Card><FinalSteps active="Broadband" /></Card>
      <h1>Broadband deals</h1>
      <p>Your move-in date is in {days} days. Most providers need 2-3 weeks to set up - book now so you're connected from day one.</p>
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
  const { data: me, reload } = useTenant();
  const [v, setV] = useState({});
  if (!me) return null;
  const g = me.state.guarantor;
  return (
    <Page><Card title="Guarantor request form" className="narrow">
      {g ? <p><FaCheckCircle color="#5cb85c" /> Request sent to {g.firstName} {g.lastName} ({g.email}) on {fmtDate(g.requestedAt)}.</p> :
        <form className="form" onSubmit={async e => { e.preventDefault(); await api('/tenant/guarantor', { method: 'POST', body: v }); reload(); }}>
          <label>Title<select className="input" value={v.title || ''} onChange={e => setV({ ...v, title: e.target.value })}>{['', 'Mr', 'Mrs', 'Ms', 'Miss', 'Dr'].map(o => <option key={o} value={o}>{o || 'Choose title'}</option>)}</select></label>
          {[['firstName', 'First name'], ['lastName', 'Last name'], ['email', 'Email (this should not be the same email address as the tenant)'], ['phone', 'Phone number']].map(([k, l]) =>
            <label key={k}>{l}<input className="input" required={k !== 'phone'} type={k === 'email' ? 'email' : 'text'} value={v[k] || ''} onChange={e => setV({ ...v, [k]: e.target.value })} /></label>)}
          <Button type="submit" disabled={v.email === me.tenant.email}>Submit</Button>
        </form>}
    </Card></Page>
  );
}

export function TenantSettings() {
  const { data: me, reload } = useTenant();
  const { logout } = useSession();
  const nav = useNavigate();
  const [mk, setMk] = useState(false);
  if (!me) return null;
  return (
    <Page title="My Account">
      <Card>
        <div className="reminder"><span><b>Marketing preferences</b><div className="muted">Set and update your marketing preferences</div></span><Button variant="outline" onClick={() => setMk(true)}>Update</Button></div>
        <div className="reminder"><span><b>Logout</b><div className="muted">Sign out of your account</div></span><Button variant="outline" onClick={async () => { await logout(); nav('/sign-in'); }}>Logout</Button></div>
        <div className="reminder"><span><b>Delete account</b><div className="muted">Submit a request to permanently delete your account and all associated data.</div></span>
          {me.state.deleteRequestedAt ? <Badge tone="amber">Requested {fmtDate(me.state.deleteRequestedAt)}</Badge> : <Button variant="outline" onClick={async () => { if (confirm('Request account deletion?')) { await api('/tenant/delete-request', { method: 'POST' }); reload(); } }}>Request account deletion</Button>}</div>
      </Card>
      {mk && <Modal title="Marketing preferences" onClose={() => setMk(false)}>
        <MarketingForm initial={me.marketing} onSave={async v => { await api('/tenant/marketing', { method: 'PUT', body: v }); setMk(false); reload(); }} />
      </Modal>}
    </Page>
  );
}
function MarketingForm({ initial, onSave }) {
  const [v, setV] = useState(initial || {});
  return <div className="form">{['email', 'sms', 'phone'].map(k => <label key={k} style={{ flexDirection: 'row', gap: 10 }}><input type="checkbox" checked={!!v[k]} onChange={e => setV({ ...v, [k]: e.target.checked })} /> {k.toUpperCase()}</label>)}<Button onClick={() => onSave(v)}>Save</Button></div>;
}
