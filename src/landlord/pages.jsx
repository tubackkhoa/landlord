// Landlord hub pages: home (action centre, portfolio), property detail tabs, contract signing, settings.
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { FaBolt, FaHome, FaFilter, FaShieldAlt, FaUmbrella, FaLeaf, FaFire, FaLightbulb, FaFilePdf, FaUpload, FaPen, FaTrash, FaCalendarAlt, FaChevronDown, FaChevronUp, FaClock, FaUserCheck, FaUser, FaMinusCircle } from 'react-icons/fa';
import { Page, Card, Badge, Button, Tabs, Loading, Modal, NotFound } from '../components/ui';
import { ContactCard, hasContact } from '../components/SiteInfo';
import { TermsView } from '../components/TermsForm';
import { api, useApi, fmtDate, money, SERVICE_LEVEL, titleCase, UTILITY_STATUS } from '../lib/api';
import { readFile } from '../components/crud';
import { useSession } from '../auth/session';
import { PasswordRow } from '../components/PasswordRow';

const line = a => [a.line1, a.line2].filter(Boolean).join(', ');
const full = a => [a.line1, a.line2, a.line3, a.postcode, a.country].filter(Boolean).join(', ');
const MGMT = { fullyManaged: 'Fully managed', managedAndRentCollection: 'Fully managed', letOnly: 'Let only', rentCollection: 'Rent collection' };
const TTYPE = { ast: 'AST', assured: 'Assured Tenancy' };
const TSTATUS = { past: ['Completed', 'grey'], current: ['Active tenancy', 'green'], upcoming: ['Upcoming', 'blue'], openApplication: ['Open application', 'blue'] };
const ACTION = { signTenancyAgreement: 'Sign Rental Contract', signTermsOfBusiness: 'Sign Terms of Business', amlCheck: 'Complete AML check', answerOffer: 'Answer the offer for your property', approveReport: 'Approve the reference report' };
const PAGE = { answerOffer: 'offer', approveReport: 'report' };
const DOCS = { epc: ['EPC', FaLeaf], gasSafety: ['Gas safety', FaFire], eicr: ['EICR', FaLightbulb] };
// Runs a save, shows the server's message if it is refused
function useSave() {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const save = async fn => { setErr(''); setBusy(true); try { await fn(); return true; } catch (e) { setErr(e.message); return false; } finally { setBusy(false); } };
  return { save, busy, error: err && <p className="error" role="alert">{err}</p> };
}
const LinkButton = props => <button type="button" className="btn ghost sm" {...props} />;

export const LandlordRedirect = () => <Navigate to="/landlord-hub/home" replace />;

export function LandlordHubHome() {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState({ company: [], hmo: [] });
  const [open, setOpen] = useState(false);
  const { data, error, reload } = useApi('/landlord/home', { q, company: filter.company.join(','), hmo: filter.hmo.join(',') });
  const nav = useNavigate();
  if (!data) return <Loading error={error} reload={reload} />;
  return (
    <Page>
      <h1 className="ll-title">Welcome back to your landlord hub</h1>
      <div className={'ll-grid' + (hasContact() ? '' : ' one')}>
        <div>
          <Card title={<><FaBolt /> Action centre</>}>
            <p>Offers to answer, and contracts and Terms of Business to sign, appear here. For anything else, please check your email.</p>
            {data.actions.length === 0 && <div className="ll-box muted">You're all caught up — no actions due.</div>}
            {data.actions.map(a => (
              <div key={a.type + (a.termsId ?? a.tenancyId)} className="ll-box ll-action">
                <div><b>{ACTION[a.type] || titleCase(a.type)}</b><div className="muted">{full(a.property.address)}</div></div>
                <span className="ll-due"><FaClock color="#f0932b" /> Due now</span>
                <Button onClick={() => nav(a.termsId ? `/landlord-hub/terms/${a.termsId}` : `/landlord-hub/${PAGE[a.type] || 'sign'}/${a.tenancyId}`)}>{PAGE[a.type] ? 'Review' : 'Review and sign'}</Button>
              </div>
            ))}
          </Card>
          <div className="ll-portfolio-head">
            <h2><FaHome /> Your property portfolio</h2>
            <input className="input" placeholder="Search by address or postcode" value={q} onChange={e => setQ(e.target.value)} />
            <Button variant="outline" onClick={() => setOpen(true)}><FaFilter /> Filter</Button>
          </div>
          {data.summary.map(s => {
            const c = data.companies.find(c => c.id === s.companyId);
            const props = data.properties.filter(p => p.company.id === s.companyId);
            return (
              <Card key={s.companyId}>
                <div className="ll-company">
                  {c.logoUrl && <img src={c.logoUrl} alt="" />}
                  <div><div style={{ fontSize: 18 }}>{c.name}</div><div className="muted">{s.propertyCount} {s.propertyCount === 1 ? 'Property' : 'Properties'}</div></div>
                  <div style={{ marginLeft: 'auto', textAlign: 'right' }}>Identity check<div><FaMinusCircle color="#666" /> {s.landlordIdentityCheck ? titleCase(s.landlordIdentityCheck.status) : 'Not requested'}</div></div>
                </div>
                <div className="table-wrap"><table className="table">
                  <thead><tr><th>Property address</th><th>Status</th><th>Monthly rent</th><th /></tr></thead>
                  <tbody>{props.map(p => (
                    <tr key={p.id}>
                      <td>{line(p.address)}<div className="muted">{p.address.line3}, {p.address.postcode}</div></td>
                      <td>{p.occupancyStatus === 'occupied' ? <><FaUserCheck color="#2a9d8f" /> Occupied</> : <><FaUser color="#999" /> Vacant</>}</td>
                      <td>£{(p.monthlyRent.amount / 100).toFixed(2)}</td>
                      <td style={{ textAlign: 'right' }}><Button variant="outline" onClick={() => nav(`/landlord-hub/landlord/${p.landlordId}/property/${p.id}/overview`)}>View details</Button></td>
                    </tr>))}
                    {!props.length && <tr><td colSpan={4} className="muted">{s.propertyCount ? 'No properties match your search.' : 'You have no properties with this agency yet.'}</td></tr>}
                  </tbody>
                </table></div>
              </Card>
            );
          })}
        </div>
        {hasContact() && <div><ContactCard /></div>}
      </div>
      {open && <FilterModal companies={data.companies} value={filter} onClose={() => setOpen(false)} onApply={v => { setFilter(v); setOpen(false); }} />}
    </Page>
  );
}

function FilterModal({ companies, value, onApply, onClose }) {
  const [v, setV] = useState(value);
  const toggle = (k, x) => setV({ ...v, [k]: v[k].includes(x) ? v[k].filter(y => y !== x) : [...v[k], x] });
  return (
    <Modal title="Filter" onClose={onClose}>
      <div className="form">
        <b>Agency</b>{companies.map(c => <label key={c.id} className="check"><input type="checkbox" checked={v.company.includes(c.id)} onChange={() => toggle('company', c.id)} /> {c.name}</label>)}
        <b>Type</b>{[['hmo', 'HMO'], ['nonHmo', 'Non-HMO']].map(([k, l]) => <label key={k} className="check"><input type="checkbox" checked={v.hmo.includes(k)} onChange={() => toggle('hmo', k)} /> {l}</label>)}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}><Button variant="outline" onClick={() => onApply({ company: [], hmo: [] })}>Reset</Button><Button onClick={() => onApply(v)}>Apply</Button></div>
      </div>
    </Modal>
  );
}

export function LandlordProperty() {
  const { lid, pid, tab = 'overview' } = useParams();
  const { data, error, reload } = useApi(`/landlord/property/${pid}`);
  if (error) return <NotFound />;
  if (!data) return null;
  const p = data.property, b = `/landlord-hub/landlord/${lid}/property/${pid}`;
  return (
    <Page crumb={<><Link to="/landlord-hub/home">Home</Link> / {line(p.address)}</>}>
      <h1 className="ll-title" style={{ marginBottom: 4 }}>{line(p.address)}</h1>
      <div style={{ fontSize: 18, marginBottom: 16 }}>{p.address.line3}, {p.address.postcode}</div>
      <Tabs items={[['overview', 'Overview'], ['tenancies', 'Tenancies'], ['termsOfBusiness', 'Terms of Business'], ['utilities', 'Utilities']].map(([k, label]) => ({ to: `${b}/${k}`, label }))} />
      {tab === 'overview' && <PropertyOverview d={data} reload={reload} b={b} />}
      {tab === 'tenancies' && <PropertyTenancies d={data} b={b} />}
      {tab === 'termsOfBusiness' && <Card><div className="table-wrap"><table className="table"><thead><tr>{['Service level', 'Status', 'Date created', 'Management fee', 'Fee frequency'].map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{data.termsOfBusiness.length ? data.termsOfBusiness.map((t, i) => <tr key={i}><td>{MGMT[t.serviceLevel] || SERVICE_LEVEL[t.serviceLevel] || t.serviceLevel}</td><td>{t.id && t.text ? <Link to={`/landlord-hub/terms/${t.id}`}>{t.status === 'signed' ? 'Signed' : 'Read and sign'}</Link> : titleCase(t.status)}</td><td>{fmtDate(t.createdAt)}</td><td>{t.managementFee}</td><td>{t.feeFrequency}</td></tr>) : <tr><td colSpan={5} className="muted" style={{ textAlign: 'center' }}>No results found.</td></tr>}</tbody></table></div>
        <div className="muted" style={{ textAlign: 'right' }}>{data.termsOfBusiness.length ? `1 - ${data.termsOfBusiness.length}` : '0 - 0'} of {data.termsOfBusiness.length}</div></Card>}
      {tab === 'utilities' && data.moves.canMoveOut?.length > 0 && <MoveOut pid={p.id} tenancies={data.moves.canMoveOut} reload={reload} />}
      {tab === 'utilities' && <Card>{data.moves.propertyMoves.length ? data.moves.propertyMoves.map(m => <div key={m.id} className="ll-box"><div className="ll-row"><b>{titleCase(m.type)} · {fmtDate(m.date)}</b><Badge tone={m.status === 'inProgress' ? 'amber' : 'green'}>{titleCase(m.status)}</Badge></div>
        {m.utilities.map((u, i) => { const [label, tone] = UTILITY_STATUS[u.status] || [titleCase(u.status), 'grey']; return <div key={i} className="ll-row" style={{ marginTop: 8 }}><span>{titleCase(u.type)}{u.supplier && <span className="muted"> · {u.supplier}</span>}</span><Badge tone={tone}>{label}</Badge></div>; })}</div>)
        : <p>Once all parties have signed a new tenancy agreement, a corresponding move in will automatically appear here.</p>}</Card>}
    </Page>
  );
}

function PropertyOverview({ d, reload, b }) {
  const [ins, setIns] = useState(false);
  const [upload, setUpload] = useState(null);
  const { save, error } = useSave();
  const moving = d.moves.propertyMoves.filter(m => m.status === 'inProgress').length;
  const p = d.property, llbc = d.llbc[0], rp = d.rentProtection.coverage[0];
  const insured = llbc?.insuranceInPlace;
  return (
    <div className="ll-overview">
      <Card title={<><FaHome /> Property details</>}>
        <h4>Status</h4><Badge tone={p.occupancyStatus === 'occupied' ? 'green' : 'grey'}>{titleCase(p.occupancyStatus)}</Badge>
        <h4>Property management</h4><div className="ll-box ll-mgmt">{MGMT[p.managementLevel] || titleCase(p.managementLevel)}{p.company.logoUrl && <img src={p.company.logoUrl} alt={p.company.name} />}</div>
        <h4>Utility Management</h4><div className="ll-row"><span>{moving ? `${moving} ${moving === 1 ? 'move' : 'moves'} in progress` : 'No moves in progress'}</span><Link to={`${b}/utilities`}>View details</Link></div>
      </Card>
      <Card title={<><FaShieldAlt /> Protection Centre</>}>
        <div className="ll-protect">
          <div className="ll-box">
            <div className="ll-row"><b><FaUmbrella /> Building &amp; Contents Insurance</b>{llbc && <Badge tone={insured ? 'green' : 'amber'}>{insured ? 'Insured' : 'Not insured'}</Badge>}</div>
            <p>{d.insurance[0]?.expiryDate ? `Expires ${fmtDate(d.insurance[0].expiryDate)}` : 'Expiry date not provided'}</p>
            <LinkButton onClick={() => setIns(true)}><FaPen /> {llbc ? 'Edit details' : 'Add details'}</LinkButton>
            {llbc && <> <LinkButton onClick={() => confirm('Remove your insurance details?') && save(async () => { await api(`/landlord/property/${p.id}/insurance`, { method: 'DELETE' }); reload(); })}><FaTrash /> Remove</LinkButton></>}
          </div>
          <div className="ll-box">
            <div className="ll-row"><b><FaHome /> Rent Protection Cover</b><Badge tone={rp.status === 'noPolicies' ? 'amber' : 'green'}>{rp.status === 'noPolicies' ? 'Not covered' : 'Covered'}</Badge></div>
            <p>{rp.status === 'noPolicies' ? 'This property is not covered. Please contact your agent about Rent Protection Cover.' : `Policy expires ${fmtDate(rp.mostRecentPolicy?.endDate)}`}</p>
          </div>
        </div>
        {error}
        <div className="ll-docs">
          {d.safety.map(s => { const [label, Icon] = DOCS[s.type] || [titleCase(s.type), FaFilePdf]; return (
            <div key={s.type} className="ll-box">
              <div className="ll-row"><b><Icon /> {label}</b>{s.status !== 'uploaded' && <Badge tone={s.status === 'expired' ? 'red' : 'grey'}>{titleCase(s.status)}</Badge>}</div>
              <p>{s.hasDocument ? (s.expiresAt ? `${s.status === 'expired' ? 'Expired' : 'Expires'} ${fmtDate(s.expiresAt)}` : 'Uploaded') : 'No certificate on file'}</p>
              {s.hasDocument && <div className="muted" style={{ marginBottom: 8 }}>{s.canEdit ? `Added by you: ${s.fileName}` : 'Supplied by your agent'}{s.fileUrl && <> · <a href={s.fileUrl} target="_blank" rel="noreferrer">Open</a></>}</div>}
              {(s.canEdit || s.canUpload) && <LinkButton onClick={() => setUpload(s.type)}><FaUpload /> {s.canEdit ? 'Replace' : 'Upload'}</LinkButton>}
              {s.canEdit && <> <LinkButton onClick={() => confirm('Remove this certificate?') && save(async () => { await api(`/landlord/property/${p.id}/safety/${s.type}`, { method: 'DELETE' }); reload(); })}><FaTrash /> Remove</LinkButton></>}
            </div>); })}
        </div>
      </Card>
      {ins && <InsuranceModal initial={llbc} onClose={() => setIns(false)} onSave={async v => { await api(`/landlord/property/${p.id}/insurance`, { method: 'PUT', body: v }); setIns(false); reload(); }} />}
      {upload && <UploadModal type={upload} onClose={() => setUpload(null)} onSave={async v => { await api(`/landlord/property/${p.id}/safety/${upload}`, { method: 'POST', body: v }); setUpload(null); reload(); }} />}
    </div>
  );
}

function InsuranceModal({ initial, onSave, onClose }) {
  const { save, busy, error } = useSave();
  const [v, setV] = useState({ insuranceInPlace: initial?.insuranceInPlace ?? true, expiryDate: initial?.expiryDate?.slice(0, 10) || '', noPolicyReason: initial?.noPolicyReason || '' });
  return (
    <Modal title="Building & Contents Insurance" onClose={onClose}>
      <form className="form" onSubmit={e => { e.preventDefault(); save(() => onSave({ ...v, expiryDate: v.insuranceInPlace ? v.expiryDate || null : null })); }}>
        <b>Do you have buildings and contents insurance in place for this property?</b>
        <label className="check"><input type="radio" checked={v.insuranceInPlace} onChange={() => setV({ ...v, insuranceInPlace: true })} /> Yes</label>
        <label className="check"><input type="radio" checked={!v.insuranceInPlace} onChange={() => setV({ ...v, insuranceInPlace: false })} /> No</label>
        {v.insuranceInPlace ? <label><span>Policy expiry date</span><input className="input" type="date" min={new Date().toISOString().slice(0, 10)} value={v.expiryDate} onChange={e => setV({ ...v, expiryDate: e.target.value })} /></label>
          : <label><span>Reason (optional)</span><input className="input" value={v.noPolicyReason} onChange={e => setV({ ...v, noPolicyReason: e.target.value })} /></label>}
        {error}
        <Button type="submit" disabled={busy}>Save</Button>
      </form>
    </Modal>
  );
}

function UploadModal({ type, onSave, onClose }) {
  const { save, busy, error } = useSave();
  const [file, setFile] = useState(null);
  const [expiresAt, setExp] = useState('');
  return (
    <Modal title={`Upload ${DOCS[type]?.[0] || type} certificate`} onClose={onClose}>
      <form className="form" onSubmit={e => { e.preventDefault(); save(async () => onSave({ fileName: file.name, expiresAt, data: await readFile(file) })); }}>
        <label><span>Certificate (PDF or image, up to 10 MB)</span><input className="input" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" required onChange={e => setFile(e.target.files[0])} /></label>
        <label><span>Expiry date</span><input className="input" type="date" min={new Date().toISOString().slice(0, 10)} required value={expiresAt} onChange={e => setExp(e.target.value)} /></label>
        <p className="muted">Your agent can open this file.</p>
        {error}
        <Button type="submit" disabled={busy}>Upload</Button>
      </form>
    </Modal>
  );
}

// Only for a home that the landlord manages (let only). The agent gets it; nothing is sent to suppliers or tenants
function MoveOut({ pid, tenancies, reload }) {
  const [open, setOpen] = useState(false), [review, setReview] = useState(false), [v, setV] = useState({}), { save, busy, error } = useSave();
  const start = () => { setV({ tenancyId: tenancies[0].id, moveDate: '', suppliers: '' }); setReview(false); setOpen(true); }, t = tenancies.find(x => x.id === v.tenancyId);
  const WHO = { agent: 'I would like my agent to tell them', landlord: 'I will tell them myself' };
  return <>
    <p><Button onClick={start}>Add a move out</Button></p>
    {open && <Modal title="Add a move out" onClose={() => setOpen(false)}>{!review ? <form className="form" onSubmit={e => { e.preventDefault(); setReview(true); }}>
      {tenancies.length > 1 && <label><span>Who is moving out?</span><select className="input" value={v.tenancyId} onChange={e => setV({ ...v, tenancyId: +e.target.value })}>{tenancies.map(x => <option key={x.id} value={x.id}>{[x.bedroom && `Room ${x.bedroom}`, x.tenants.join(', ')].filter(Boolean).join(': ')}</option>)}</select></label>}
      <label><span>Move out date</span><input className="input" type="date" required min={t?.startDate?.slice(0, 10)} value={v.moveDate} onChange={e => setV({ ...v, moveDate: e.target.value })} /></label>
      <b>Who tells the council and the gas, electricity and water suppliers?</b>
      {Object.entries(WHO).map(([k, l]) => <label key={k} className="check"><input type="radio" name="suppliers" required checked={v.suppliers === k} onChange={() => setV({ ...v, suppliers: k })} /> {l}</label>)}
      <Button type="submit">Continue</Button></form> : <>
      <p>Moving out on <b>{fmtDate(v.moveDate)}</b>: {t?.tenants.join(', ')}</p><p>Council and suppliers: {WHO[v.suppliers]}.</p>
      <p className="muted">This tells your agent. It does not end the tenancy or give notice to the tenants.</p>{error}
      <div className="actions"><Button disabled={busy} onClick={() => save(async () => { await api(`/landlord/property/${pid}/move-out`, { method: 'POST', body: v }); setOpen(false); reload(); })}>Add move out</Button><Button variant="ghost" onClick={() => setReview(false)}>Back</Button></div></>}</Modal>}
  </>;
}

const DOC_STATUS = { toSign: 'To sign', completed: 'Signed by everyone', sent: 'Sent', accepted: 'Accepted', refused: 'Refused', approved: 'Approved' };
const docStatus = d => `${DOC_STATUS[d.status] || titleCase(d.status)}${d.completedDate ? ` on ${fmtDate(d.completedDate)}` : ''}`;
export function LandlordTenancy() {
  const { lid, pid, id } = useParams(), { data, error } = useApi(`/landlord/property/${pid}`); if (error) return <NotFound />; if (!data) return null;
  const t = data.tenancies.find(x => x.id === +id), p = data.property, b = `/landlord-hub/landlord/${lid}/property/${pid}`; if (!t) return <NotFound />;
  const people = t.tenants.flatMap(x => [{ key: x.id, name: x.name, role: 'Tenant' }, ...(x.guarantor ? [{ key: `g${x.id}`, name: x.guarantor.name, role: `Guarantor of ${x.name}` }] : [])]), [label, tone] = TSTATUS[t.status] || [titleCase(t.status), 'grey'];
  const docs = [...t.documents, ...(t.landlordSignedAt ? [{ type: 'yourSignature', status: 'signed', completedDate: t.landlordSignedAt }] : [])];
  return (
    <Page crumb={<><Link to="/landlord-hub/home">Home</Link> / <Link to={`${b}/overview`}>{line(p.address)}</Link> / <Link to={`${b}/tenancies`}>Tenancies</Link> / Tenancy details</>}>
      <h1 className="ll-title" style={{ marginBottom: 4 }}>{line(p.address)}</h1>
      <p><Badge tone={tone}>{label}</Badge> {t.status === 'openApplication' ? 'Proposed start' : 'Start'}: {fmtDate(t.startDate)}{t.endDate && ` · End: ${fmtDate(t.endDate)}`}{t.bedroom && ` · Room ${t.bedroom}`}</p>
      <Card title="Documents"><div className="table-wrap"><table className="table"><thead><tr><th>Document</th><th>Status</th><th /></tr></thead><tbody>
        {docs.map((d, i) => <tr key={i}><td><FaFilePdf /> {titleCase(d.type)}</td><td>{docStatus(d)}</td><td style={{ textAlign: 'right' }}>{d.url && <a href={d.url} target="_blank" rel="noreferrer">View</a>}</td></tr>)}
        {!docs.length && <tr><td colSpan={3} className="muted">No documents yet.</td></tr>}</tbody></table></div></Card>
      <div className="grid c2">
        <Card title="Tenants">{people.map(x => <div key={x.key} className="kv"><b>{x.name}</b><div className="muted">{x.role}</div></div>)}{!people.length && <p className="muted">No tenants yet.</p>}</Card>
        <Card title="Rent and deposit"><div className="kv"><div className="label">Rent</div>{money(t.monthlyRent)} /month</div>
          <div className="kv"><div className="label">Deposit</div>{t.deposit ? <>{money(t.deposit.amount)}<div className="muted">{[titleCase(t.deposit.type.toLowerCase()), t.deposit.provider, t.deposit.holder && `held by ${t.deposit.holder}`].filter(Boolean).join(' · ')}</div></> : 'None'}</div>
          <div className="kv"><div className="label">Tenancy</div>{TTYPE[t.type] || titleCase(t.type)} | {MGMT[t.managementLevel] || titleCase(t.managementLevel)}</div></Card>
      </div>
    </Page>
  );
}

function PropertyTenancies({ d, b }) {
  const [open, setOpen] = useState({});
  const list = [...d.tenancies].sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)));
  return (<>
    {!list.length && <Card><p className="muted">No tenancies for this property yet.</p></Card>}
    {list.map(t => {
      const [label, tone] = TSTATUS[t.status] || [titleCase(t.status), 'grey'];
      return (
        <Card key={t.id}>
          <div className="ll-row"><Badge tone={tone}>{label}</Badge><span><FaCalendarAlt /> {t.status === 'openApplication' ? `Proposed start: ${fmtDate(t.startDate)}` : !t.endDate ? `${t.status === 'upcoming' ? 'Starts' : 'Started'}: ${fmtDate(t.startDate)}` : `${fmtDate(t.startDate)} - ${fmtDate(t.endDate)}`}</span></div>
          <hr />
          <div style={{ fontSize: 18 }}>{money(t.monthlyRent)} /month</div>
          <div className="muted">{t.isAssuredTenancyTransition ? 'Assured Tenancy (Transitioned from AST)' : TTYPE[t.type] || titleCase(t.type)} | {MGMT[t.managementLevel] || titleCase(t.managementLevel)}</div>
          <hr />
          <a href="#" className="ll-more" onClick={e => { e.preventDefault(); setOpen({ ...open, [t.id]: !open[t.id] }); }}>{open[t.id] ? <FaChevronUp /> : <FaChevronDown />} Show {open[t.id] ? 'less' : 'more'} details</a> <Link style={{ float: 'right' }} to={`${b}/tenancy/${t.id}`}>View tenancy details</Link>
          {open[t.id] && <div className="ll-details">
            <div><h4>Tenants</h4>{t.tenants.map(x => <div key={x.id}>{x.name}{x.guarantor && <span className="muted"> (guarantor: {x.guarantor.name})</span>}</div>)}</div>
            <div><h4>Deposit</h4>{t.deposit ? <>{money(t.deposit.amount)} · {titleCase(t.deposit.type.toLowerCase())}<div className="muted">{[t.deposit.provider, t.deposit.holder && `held by ${t.deposit.holder}`].filter(Boolean).join(' · ')}</div></> : 'None'}</div>
            <div><h4>Documents</h4>{t.documents.map(doc => <div key={doc.fileId}><FaFilePdf /> {doc.url ? <a href={doc.url} target="_blank" rel="noreferrer">{titleCase(doc.type)}</a> : titleCase(doc.type)} <span className="muted">— {titleCase(doc.status)} {doc.completedDate && fmtDate(doc.completedDate)}</span></div>)}
              {t.landlordSignedAt && <div><FaFilePdf /> Tenancy Agreement <span className="muted">— signed by you {fmtDate(t.landlordSignedAt)}</span></div>}</div>
          </div>}
        </Card>);
    })}
    <div className="muted" style={{ textAlign: 'right' }}>{list.length ? 1 : 0} - {list.length} of {list.length}</div>
  </>);
}

const plain = s => s.trim().replace(/\s+/g, ' ').toLowerCase();
// Action centre → "Review and sign" (rental contract)
// The offer notice that the agent sent: accept or refuse it
export function OfferNotice() {
  const { id } = useParams(), { data: o, error, reload } = useApi(`/landlord/offer/${id}`), [note, setNote] = useState(''), { save, busy, error: saveError } = useSave();
  if (error) return <NotFound />; if (!o) return null;
  const answer = a => (a === 'accepted' || confirm('Refuse this offer?')) && save(async () => { await api(`/landlord/offer/${id}`, { method: 'POST', body: { answer: a, note, version: o.version } }); reload(); });
  return (
    <Page crumb={<><Link to="/landlord-hub/home">Home</Link> / Offer</>} title="An offer for your property" sub={o.address}><Card className="narrow">
      <p>Sent on {fmtDate(o.sentAt)}. <a href={`/api/landlord/offer/${id}/file`} target="_blank" rel="noreferrer">Open the offer notice</a></p>
      {o.answer ? <p><Badge tone={o.answer === 'accepted' ? 'green' : 'red'}>{titleCase(o.answer)}</Badge> by {o.answeredBy} on {fmtDate(o.answeredAt)}. <Link to="/landlord-hub/home">Back to home</Link></p> : <div className="form">
        <label><span>A message for your agent (optional)</span><textarea className="input" rows={3} value={note} onChange={e => setNote(e.target.value)} /></label>{saveError}
        <div className="actions"><Button disabled={busy} onClick={() => answer('accepted')}>Accept the offer</Button><Button variant="outline" disabled={busy} onClick={() => answer('refused')}>Refuse</Button></div></div>}
    </Card></Page>
  );
}
export function ReferenceReport() {
  const { id } = useParams(), { data: r, error, reload } = useApi(`/landlord/report/${id}`), { save, busy, error: saveError } = useSave(); if (error) return <NotFound />; if (!r) return null;
  return (
    <Page crumb={<><Link to="/landlord-hub/home">Home</Link> / Reference report</>} title="Reference report" sub={r.address}><Card className="narrow">
      <p>Sent on {fmtDate(r.sentAt)}. <a href={`/api/landlord/report/${id}/file`} target="_blank" rel="noreferrer">Open the report</a></p>
      {r.approvedAt ? <p><Badge tone="green">Approved</Badge> by {r.approvedBy} on {fmtDate(r.approvedAt)}. <Link to="/landlord-hub/home">Back to home</Link></p> : r.signOff ? <>{saveError}<Button disabled={busy} onClick={() => save(async () => { await api(`/landlord/report/${id}`, { method: 'POST', body: { version: r.version } }); reload(); })}>Approve these tenants</Button><p className="muted">Do you have doubts? Contact your agent instead.</p></> : <p>You don't have to do anything. <Link to="/landlord-hub/home">Back to home</Link></p>}
    </Card></Page>
  );
}

export function SignContract() {
  const { id } = useParams();
  const { session } = useSession();
  const { data, error, reload } = useApi(`/landlord/tenancy/${id}`);
  const [name, setName] = useState('');
  const { save, busy, error: saveError } = useSave();
  if (error) return <NotFound />;
  if (!data) return null;
  const t = data.tenancy, me = session.user.name;
  return (
    <Page crumb={<><Link to="/landlord-hub/home">Home</Link> / Sign Rental Contract</>} title="Sign Rental Contract" sub={full(data.property.address)}>
      <Card title="Tenancy summary">
        <div className="ll-details">
          <div><h4>Proposed start</h4>{fmtDate(t.startDate)}</div>
          <div><h4>Rent</h4>{money(t.monthlyRent)} /month</div>
          <div><h4>Type</h4>{TTYPE[t.type] || t.type} | {MGMT[t.managementLevel]}</div>
          <div><h4>Tenants</h4>{t.tenants.map(x => x.name).join(', ')}</div>
          <div><h4>Deposit</h4>{t.deposit ? [money(t.deposit.amount), t.deposit.provider].filter(Boolean).join(' · ') : 'None'}</div>
          <div><h4>Documents</h4>{t.documents.length ? t.documents.map(doc => <div key={doc.type}>{doc.url ? <a href={doc.url} target="_blank" rel="noreferrer">Open the {titleCase(doc.type).toLowerCase()}</a> : titleCase(doc.type)}</div>) : 'None yet'}</div>
        </div>
      </Card>
      <Card title="Signature">
        {data.signedAt ? <p><Badge tone="green">Signed</Badge> You signed this contract on {fmtDate(data.signedAt)}. <Link to="/landlord-hub/home">Back to home</Link></p> : !data.canSign ? <p>{data.waitingForAgreement ? "Your agent hasn't added the tenancy agreement yet. You can sign it once it is here." : "This contract doesn't need your signature."} <Link to="/landlord-hub/home">Back to home</Link></p> : (
          <form className="form" onSubmit={e => { e.preventDefault(); save(async () => { await api(`/landlord/tenancy/${id}/sign`, { method: 'POST', body: { name, fileId: t.documents.find(x => x.type === 'tenancyAgreement')?.fileId } }); reload(); }); }}>
            <p>By typing your full name below you confirm you have reviewed the tenancy agreement and agree to its terms.</p>
            <label><span>Type your full name ({me})</span><input className="input" required value={name} onChange={e => setName(e.target.value)} /></label>
            {saveError}
            <Button type="submit" disabled={busy || plain(name) !== plain(me)}>Sign contract</Button>
          </form>)}
      </Card>
    </Page>
  );
}

export function SignTerms() {
  const { id } = useParams(), { session } = useSession(), { data: x, error, reload } = useApi(`/landlord/terms/${id}`), [name, setName] = useState('');
  const { save, busy, error: saveError } = useSave(), me = session.user.name;
  if (error) return <NotFound />;
  if (!x) return null;
  return (
    <Page crumb={<><Link to="/landlord-hub/home">Home</Link> / Terms of Business</>} title="Terms of Business" sub={x.address}>
      <Card title={`With ${x.company.name}`}>
        <TermsView x={x} />
      </Card>
      <Card title="Signature">{x.status === 'signed' ? <p><Badge tone="green">Signed</Badge> By {x.signedBy} on {fmtDate(x.signedAt)}. <Link to="/landlord-hub/home">Back to home</Link></p> : (
        <form className="form" onSubmit={e => { e.preventDefault(); save(async () => { await api(`/landlord/terms/${id}/sign`, { method: 'POST', body: { name, version: x.version } }); reload(); }); }}>
          <p>By typing your full name below you confirm that you have read these terms and agree to them.</p>
          <label><span>Type your full name ({me})</span><input className="input" required value={name} onChange={e => setName(e.target.value)} /></label>
          {saveError}<Button type="submit" disabled={busy || plain(name) !== plain(me)}>Sign terms</Button>
        </form>)}</Card>
    </Page>
  );
}

export function LandlordSettings() {
  const { logout, refresh } = useSession();
  const { data, reload } = useApi('/landlord/contact');
  const nav = useNavigate();
  return (
    <Page title="My Account">
      {data?.map(l => <ContactForm key={l.id} landlord={l} many={data.length > 1} onSaved={() => { reload(); refresh(); }} />)}
      <Card><PasswordRow /><div className="reminder"><span><b>Logout</b><div className="muted">Sign out of your account</div></span><Button variant="outline" onClick={async () => { await logout(); nav('/sign-in'); }}>Logout</Button></div></Card>
    </Page>
  );
}

const FIELDS = [['address1', 'Address line 1', true], ['address2', 'Address line 2'], ['city', 'City'], ['postcode', 'Postcode', true]];
function ContactForm({ landlord: l, many, onSaved }) {
  const [v, setV] = useState(l), [done, setDone] = useState(false);
  const { save, busy, error } = useSave();
  useEffect(() => setV(l), [l]);
  const set = patch => { setDone(false); setV({ ...v, ...patch }); };
  return (
    <Card title={many ? `Contact details: ${l.name}` : 'Contact details'}>
      <form onSubmit={async e => { e.preventDefault(); if (await save(() => api(`/landlord/contact/${l.id}`, { method: 'PUT', body: { name: v.name, phone: v.phone, address: v.address } }))) { setDone(true); onSaved(); } }}>
        <div className="form-grid">
          <label>Full name<input className="input" required value={v.name} onChange={e => set({ name: e.target.value })} /></label>
          <label>Phone<input className="input" type="tel" value={v.phone} onChange={e => set({ phone: e.target.value })} /></label>
          <label>Email<input className="input" value={v.email} disabled /><small className="muted">This is how you sign in. Ask your agent to change it.</small></label>
          {FIELDS.map(([k, label, required]) => <label key={k}>{label}<input className="input" required={required} value={v.address[k]} onChange={e => set({ address: { ...v.address, [k]: e.target.value } })} /></label>)}
        </div>
        {error}
        <p><Button type="submit" disabled={busy}>Save changes</Button> {done && <Badge tone="green">Saved</Badge>}</p>
      </form>
    </Card>
  );
}
