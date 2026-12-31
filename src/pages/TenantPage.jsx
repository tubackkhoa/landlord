// One tenant of a tenancy: payments, references, documents and emails. Server: tenancy-people.js, references.js, mail.js.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, Card, DataTable, Field, Form, FormField, Loading, Modal, NotFound, Page, Tabs } from '../components/ui';
import { useAct } from '../components/useAct';
import { addr, api, base, fmtDate, money, titleCase, TITLES, useApi } from '../lib/api';
import { affordable, follow, joinName } from '../lib/tenancy';

export const refState = x => (x?.passedAt ? `accepted by ${x.passedBy} on ${fmtDate(x.passedAt)}` : x?.rejectedAt ? `rejected by ${x.rejectedBy} on ${fmtDate(x.rejectedAt)}` : x?.submittedAt ? `form received ${fmtDate(x.submittedAt)}, ready for review` : x?.note ? `form sent back (${x.note})` : 'waiting for the form');
const when = d => (d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '-');
const TABS = [['payments', 'Payments'], ['referencing', 'Referencing'], ['documents', 'Documents'], ['emails', 'Emails']];

const f = (name, label, type, extra) => ({ name, label, type, ...extra }), req = { required: true };
const address = (p, title) => [f(p + 'line1', `${title}: address line 1`), f(p + 'line2', 'Address line 2'), f(p + 'line3', 'Town or city'), f(p + 'postcode', 'Postcode')];
const FIELDS = [f('title', 'Title', 'select', { options: [['', '–'], ...TITLES.map(x => [x, x])] }), f('forename', 'First name', 'text', req), f('middlename', 'Middle name(s) (optional)'), f('surname', 'Last name', 'text', req), f('salutation', 'Preferred greeting: Dear …'), f('fullname', 'Full name (displayed on contracts)', 'text', req), f('email', 'Email address (used to sign in)', 'email', req), f('phone', 'Phone number (optional)')];
const EXTRA = [
  ['hasPayer', "Someone else pays the deposit on the tenant's behalf", [f('payerName', 'Their name', 'text', req), f('payerEmail', 'Their email', 'email'), f('payerPhone', 'Their phone'), f('payerAddress', 'Their address')]],
  ['hasForwarding', 'Add a forwarding address and contact details', [...address('f_', 'Forwarding address'), f('f_email', 'Email', 'email'), f('f_phone', 'Phone'), f('f_nextOfKin', 'Next of kin')]],
  ['hasAddress', "Add the tenant's current address", address('a_', 'Current address')]];
const part = (v, p) => Object.fromEntries(Object.entries(v).filter(([k]) => k.startsWith(p)).map(([k, x]) => [k.slice(p.length), x])), spread = (o, p) => Object.fromEntries(Object.entries(o || {}).map(([k, x]) => [p + k, x ?? '']));

export function TenantForm({ t, x, onDone }) {
  const c = x?.contactDetails || {}, [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [v, setV] = useState({ title: c.title || '', forename: c.forename || '', middlename: c.middlename || '', surname: c.surname || '', salutation: c.salutation || '', fullname: c.fullname || '', email: x?.email || '', phone: c.phone || '', referencingRequired: x?.referencing?.required !== false, needsGuarantor: !!x?.needsGuarantor,
    hasPayer: !!x?.payer, payerName: x?.payer?.name, payerEmail: x?.payer?.email, payerPhone: x?.payer?.phone, payerAddress: x?.payer?.address, hasForwarding: !!x?.forwarding, ...spread(x?.forwarding, 'f_'), hasAddress: !!c.address?.line1, ...spread(c.address, 'a_') });
  // the full name and greeting follow the name fields until someone changes them
  const set = (k, y) => setV(o => { const n = { ...o, [k]: y }; if (['forename', 'middlename', 'surname'].includes(k)) { n.fullname = follow(o.fullname, joinName(o.forename, o.middlename, o.surname), joinName(n.forename, n.middlename, n.surname)); n.salutation = follow(o.salutation, joinName(o.forename, o.middlename, o.surname), joinName(n.forename, n.middlename, n.surname)); } return n; });
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr('');
    const body = { ...Object.fromEntries(FIELDS.map(({ name }) => [name, v[name] || ''])), referencingRequired: v.referencingRequired, needsGuarantor: v.needsGuarantor, payer: v.hasPayer ? { name: v.payerName, email: v.payerEmail, phone: v.payerPhone, address: v.payerAddress } : null, forwarding: v.hasForwarding ? part(v, 'f_') : null, address: v.hasAddress ? part(v, 'a_') : null };
    try { onDone(await api(`/tenancies/${t.id}/tenants${x ? `/${x.id}` : ''}`, { method: x ? 'PUT' : 'POST', body })); } catch (z) { setErr(z.message); setBusy(false); }
  };
  const show = list => <div className="form-grid">{list.map(y => <FormField key={y.name} f={y} value={v[y.name]} set={z => set(y.name, z)} />)}</div>, box = (k, label) => <FormField f={f(k, label, 'checkbox')} value={v[k]} set={z => set(k, z)} />;
  return (
    <form className="form" onSubmit={submit}>{show(FIELDS)}
      {EXTRA.map(([k, label, list]) => <div key={k}>{box(k, label)}{v[k] && show(k === 'hasAddress' && !v.referencingRequired ? list.map(y => ({ ...y, required: y.name !== 'a_line2' })) : list)}</div>)}
      <FormField f={f('referencingRequired', 'Ask this tenant to fill in the reference form', 'checkbox')} value={v.referencingRequired} set={z => setV(o => ({ ...o, referencingRequired: z, hasAddress: o.hasAddress || !z }))} />{box('needsGuarantor', 'Needs a guarantor')}
      {!x && <p className="muted">Nothing is emailed yet. Use “Contact tenants” on the tenancy page.</p>}{err && <p className="error" role="alert">{err}</p>}
      <Button type="submit" disabled={busy}>{busy ? 'Saving…' : x ? 'Update tenant' : 'Add tenant'}</Button></form>
  );
}

export function TenantPage() {
  const { id, tid, tab = 'payments' } = useParams(), nav = useNavigate(), { data: t, error, reload } = useApi(`/tenancies/${id}/full`), { act, busy, message } = useAct(reload), [edit, setEdit] = useState(false);
  if (error) return <NotFound />; if (!t) return <Loading />;
  const x = t.detail?.tenants?.find(y => String(y.id) === tid); if (!x) return <NotFound />;
  const c = x.contactDetails || {}, back = `${base}/tenancy/${id}/overview`, props = { t, x, act, busy, reload, path: `/tenancies/${id}/tenants/${tid}` };
  const remove = async () => { if (!confirm(`Delete ${c.fullname} from this tenancy? Their application and references are deleted too.`)) return; if (await act(() => api(props.path, { method: 'DELETE' }))) nav(back); };
  return (
    <Page crumb={<><Link to={back}>{addr(t.property.address)}</Link> / {c.fullname}</>} title={c.fullname} actions={<div className="actions"><Button variant="outline" onClick={() => setEdit(true)}>Edit tenant</Button>{t.tenancy.stage !== 6 && <Button variant="ghost" onClick={remove}>Delete tenant</Button>}</div>}>
      {message}<Tabs items={TABS.map(([k, label]) => ({ to: `${base}/tenancy/${id}/tenant/${tid}/${k}`, label }))} />
      <div className="grid side">
        <Card title="Tenant"><Field label="Name">{joinName(c.title, c.fullname)}</Field><Field label="Email">{x.email}</Field><Field label="Phone">{c.phone}</Field><Field label="Current address">{addr(c.address)}</Field>
          {x.payer && <Field label="Pays the deposit">{[x.payer.name, x.payer.email, x.payer.phone, x.payer.address].filter(Boolean).join(' · ')}</Field>}{x.forwarding && <Field label="Forwarding address">{[addr(x.forwarding), x.forwarding.email, x.forwarding.phone, x.forwarding.nextOfKin && `next of kin ${x.forwarding.nextOfKin}`].filter(Boolean).join(' · ')}</Field>}
          <Field label="Guarantor">{x.guarantor?.name ? [x.guarantor.name, x.guarantor.email, x.guarantor.phone].filter(Boolean).join(' · ') : x.needsGuarantor ? 'Needed, not on the tenancy yet' : 'None'}</Field></Card>
        <div>{tab === 'payments' ? <Payments {...props} /> : tab === 'referencing' ? <Referencing {...props} /> : tab === 'documents' ? <Documents {...props} /> : tab === 'emails' ? <Emails {...props} /> : null}</div>
      </div>
      {edit && <Modal wide title="Update tenant" onClose={() => setEdit(false)}><TenantForm t={t} x={x} onDone={() => { setEdit(false); reload(); }} /></Modal>}
    </Page>
  );
}

function Payments({ t, x }) {
  const p = t.moveInPayment, { data } = useApi('/rent_payments', { tenancyId: t.id, limit: 100, sort: '-date' });
  return <>
    <Card title="Move-in payment">{t.detail?.main?.addedBy ? <><Field label="First rent">{money(p.rent, false)}</Field><Field label="Deposit">{money(p.deposit, false)}</Field>{p.holding > 0 && <Field label="Less the holding deposit">{money(p.holding, false)}</Field>}<Field label="Total for all tenants">{money(p.total, false)}</Field><Field label="Status">{p.receivedAt ? <Badge tone="green">Received {fmtDate(p.receivedAt)}</Badge> : [6, 7].includes(t.tenancy.stage) ? <Badge tone="amber">Waiting for payment</Badge> : 'Can be asked for once everyone has signed'}</Field></> : <p className="muted">Collected in the old system.</p>}</Card>
    <Card title="Rent"><Field label="Share of the rent">{money(t.rentShares[x.id], false)} a month</Field><DataTable rows={data?.results} empty="No rent recorded for this tenancy yet" columns={[{ key: 'd', title: 'Received', render: r => fmtDate(r.date) }, { key: 'm', title: 'For', render: r => r.month }, { key: 'a', title: 'Amount', render: r => money(r.amount, false) }, { key: 'n', title: 'Note', render: r => r.note || '-' }]} /></Card>
  </>;
}

const RESULT = { passed: ['green', 'Passed'], attention: ['amber', 'Needs attention'], failed: ['red', 'Failed'] }, CHECKS = [['id', 'ID'], ['credit', 'Credit'], ['residential', 'Residential'], ['income', 'Income']];
const FILES = { id: ['id'], credit: [], residential: ['address'], income: ['income', 'other'] };
const HELP = { id: "Compare the photo with the person, and check their right to rent. This site doesn't do it for you.", credit: "Order a credit check from your own provider and record the result here. This site doesn't check credit files.", residential: 'Ask the current landlord with the button below, or call them.', income: 'Compare the income with the payslips or bank statements, and ask the employer.' };
function Referencing({ t, x, act, busy, path }) {
  const r = t.portal?.[x.id]?.references || {}, a = r.answers || {}, [sec, setSec] = useState('id'), [ask, setAsk] = useState(''), [info, setInfo] = useState(false), at = `${path}/references`, decided = r.passedAt || r.rejectedAt, share = t.rentShares[x.id], can = affordable(a.yearlyIncome), k = r.checks?.[sec];
  const decide = (body, q) => (!q || confirm(q)) && act(() => api(at, { method: 'POST', body })), rows = list => list.map(([l, y]) => y != null && y !== '' && <Field key={l} label={l}>{y}</Field>);
  const feed = <Card title="Activity feed" extra={<Button variant="outline" onClick={() => setInfo(true)}>Add information</Button>}><DataTable rows={[...(r.feed || [])].reverse().map((y, i) => ({ ...y, id: i }))} empty="Nothing yet" columns={[{ key: 'a', title: 'When', width: 150, render: y => when(y.at) }, { key: 'b', title: 'Who', width: 150, render: y => y.by }, { key: 't', title: 'What', render: y => y.text }]} />
    {info && <Modal title="Add information" onClose={() => setInfo(false)}><Form submitLabel="Add" fields={[f('text', 'What should colleagues know?', 'textarea', req)]} onSubmit={async v => { await api(`${at}/feed`, { method: 'POST', body: v }); setInfo(false); act(async () => {}); }} /></Modal>}</Card>;
  const guarantor = !x.guarantor?.name && t.tenancy.stage !== 6 && <Button variant="ghost" disabled={busy} onClick={() => confirm('Email this tenant and ask them to suggest a guarantor?') && act(() => api(`${at}/guarantor`, { method: 'POST' }), 'The tenant is asked for a guarantor')}>Request a guarantor</Button>;
  if (!r.submittedAt) return <><Card title="References"><p>{x.referencing?.required === false ? 'This tenant does not have to fill in a reference form.' : `This tenant's references: ${refState(r)}.`}</p>{x.referencing?.sections && <p className="muted">In the old system: {Object.entries(x.referencing.sections).filter(([, y]) => y).map(([l, y]) => `${titleCase(l)}: ${y}`).join(', ')}</p>}{guarantor}</Card>{r.feed?.length > 0 && feed}</>;
  return <>
    <Card title="Decision" extra={r.passedAt ? <Badge tone="green">Accepted</Badge> : r.rejectedAt ? <Badge tone="red">Rejected</Badge> : <Badge tone="amber">Ready for review</Badge>}>
      <p>{decided ? `This applicant was ${refState(r)}.` : 'Check each part below, then decide. The tenant sees that they are accepted or rejected, not your notes.'}</p>
      <div className="actions">{decided ? t.tenancy.stage <= 4 && <Button variant="outline" disabled={busy} onClick={() => decide({ result: 'reopened' })}>Reopen</Button> : <><Button disabled={busy} onClick={() => decide({ result: 'passed' }, `Accept ${x.contactDetails?.fullname}?`)}>Accept applicant</Button><Button variant="outline" disabled={busy} onClick={() => decide({ result: 'rejected' }, `Reject ${x.contactDetails?.fullname}?`)}>Reject applicant</Button><Button variant="ghost" onClick={() => setAsk('back')}>Send back to the tenant</Button></>}{guarantor}</div>
    </Card>
    <Card><Tabs items={CHECKS.map(([key, label]) => ({ key, label: `${label}${r.checks?.[key] ? `: ${RESULT[r.checks[key].result][1].toLowerCase()}` : ''}` }))} value={sec} onChange={setSec} />
      <p>{k ? <><Badge tone={RESULT[k.result][0]}>{RESULT[k.result][1]}</Badge> <span className="sub">{k.by}, {fmtDate(k.at)}{k.note && `: ${k.note}`}</span></> : <span className="muted">{HELP[sec]}</span>}</p>
      {!decided && <p><Button variant="outline" onClick={() => setAsk('check')}>{k ? 'Change the result' : 'Record the result'}</Button></p>}
      {sec === 'id' && rows([['Date of birth', fmtDate(a.dateOfBirth)], ['Nationality', a.nationality], ['Share code', a.shareCode || 'Not given'], ['National Insurance number', a.nationalInsurance], ['Emergency contact', [a.emergencyName, a.emergencyRelationship, a.emergencyPhone].filter(Boolean).join(' · ')]])}
      {sec === 'credit' && rows([['Debt judgment, bankruptcy or arrangement in the last 6 years', a.adverseCredit ? 'Yes' : 'No'], ['Details', a.adverseCreditDetails]])}
      {sec === 'residential' && <>{rows([['Current address', a.currentAddress], ['Lives there', a.housing], ['Since', a.movedIn && fmtDate(a.movedIn)], ['Previous addresses', a.previousAddresses]])}{a.housing === 'Renting' && <Referee kind="landlord" name={a.landlordName} contact={a.landlordContact} {...{ r, act, busy, at, decided }} />}</>}
      {sec === 'income' && <><p className={can >= share ? 'done' : 'alert'}>On the declared income of {money(a.yearlyIncome, false)} a year they can afford {money(can, false)} a month. Their share of the rent is {money(share, false)}.</p>{rows([['Work', a.employment], ['Job title', a.position], ['Contract', a.contractType], ['Since', a.employedSince && fmtDate(a.employedSince)], ['Savings', a.savings != null && a.savings !== '' ? money(a.savings, false) : ''], ['Notes from the tenant', a.notes]])}{a.employment === 'Employed' && <Referee kind="employer" name={a.employerName} contact={a.employerContact} {...{ r, act, busy, at, decided }} />}</>}
      {(r.files || []).filter(y => FILES[sec].includes(y.type)).map(y => <p key={y.fileId}><a href={`/api/files/${y.fileId}`} target="_blank" rel="noreferrer">{y.fileName}</a></p>)}
    </Card>{feed}
    {ask === 'back' && <Modal title="Send back to the tenant" onClose={() => setAsk('')}><Form submitLabel="Send back" fields={[f('note', 'What should the tenant change?', 'textarea', req)]} onSubmit={async v => { await api(at, { method: 'POST', body: { result: 'returned', ...v } }); setAsk(''); act(async () => {}); }} /></Modal>}
    {ask === 'check' && <Modal title={`${CHECKS.find(([y]) => y === sec)[1]} check`} onClose={() => setAsk('')}><Form initial={{ result: k?.result || 'passed', note: k?.note }} fields={[f('result', 'Result', 'select', { ...req, options: Object.entries(RESULT).map(([y, [, l]]) => [y, l]) }), f('note', 'Note for colleagues (optional)', 'textarea')]} onSubmit={async v => { await api(`${at}/checks/${sec}`, { method: 'PUT', body: v }); setAsk(''); act(async () => {}); }} /></Modal>}
  </>;
}
const ANSWERS = { lived: 'Lived at the address', from: 'Moved in', until: 'Moved out', rent: 'Monthly rent (£)', late: 'Rent paid late', damage: 'Damage or deductions', condition: 'Kept in good condition', again: 'Would rent to them again', notes: 'Notes', employed: 'Works there', position: 'Job title', contract: 'Contract', basis: 'Hours', since: 'Started on', income: 'Yearly income (£)', bonus: 'Bonus a year (£)' };
function Referee({ kind, name, contact, r, act, busy, at, decided }) {
  const x = r.referees?.[kind] || {}, known = x.email || (/@/.test(contact || '') ? contact : ''), [open, setOpen] = useState(false);
  const send = email => act(() => api(`${at}/referee`, { method: 'POST', body: { kind, email } }), o => `Sent to ${o.sentTo}`);
  return <div className="person"><div style={{ flex: 1 }}><b>{kind === 'landlord' ? 'Current landlord' : 'Employer'}: {name}</b><div className="sub">{contact}</div>
    {x.completedAt ? <><Badge tone="green">Answered {fmtDate(x.completedAt)} by {x.filledInBy}</Badge>{Object.entries(x.answers).filter(([, y]) => y).map(([k, y]) => <div key={k} className="sub">{ANSWERS[k]}: <b>{['from', 'until', 'since'].includes(k) ? fmtDate(y) : y}</b></div>)}</> : <div className="sub">{x.sentAt ? `Asked on ${fmtDate(x.sentAt)} (${x.email}). No answer yet.` : 'Not asked yet'}</div>}</div>
    {!x.completedAt && !decided && <Button variant="outline" disabled={busy} onClick={() => setOpen(true)}>{x.sentAt ? 'Ask again' : 'Ask for a reference'}</Button>}
    {open && <Modal title="Ask for a reference" onClose={() => setOpen(false)}><p>They get a link to a short form. It says who the tenant is, not their income or documents.</p><Form initial={{ email: known }} submitLabel="Send" fields={[f('email', 'Their email', 'email', req)]} onSubmit={async v => { setOpen(false); await send(v.email); }} /></Modal>}</div>;
}

function Documents({ t, x }) {
  const kinds = { id: 'Photo ID', income: 'Proof of income', address: 'Proof of address', other: 'Other' }, own = (t.portal?.[x.id]?.references?.files || []).map(y => ({ id: 'r' + y.fileId, name: y.fileName, url: `/api/files/${y.fileId}`, kind: kinds[y.type] })), shared = (t.detail?.files || []).map(y => ({ id: y.fileId, name: y.fileName, url: y.fileUrl, kind: titleCase(y.type) }));
  const cols = [{ key: 'n', title: 'Document', render: y => <a href={y.url} target="_blank" rel="noreferrer">{y.name}</a> }, { key: 'k', title: 'Kind', render: y => y.kind }];
  return <><Card title="Sent by this tenant"><DataTable rows={own} columns={cols} empty="Nothing yet" /></Card><Card title="Shared with all tenants"><DataTable rows={shared} columns={cols} empty="Nothing yet" /></Card></>;
}

function Emails({ t, x, act, busy }) {
  const rows = (t.detail?.emails || []).filter(e => e.tenantId === x.id).map((e, i) => ({ ...e, key: e.id, id: i })).reverse(), [open, setOpen] = useState(null);
  const again = (e, to) => (to === 'me' || confirm(`Send “${e.subject}” to ${x.email} again?`)) && act(() => api(`/tenancies/${t.id}/emails/${e.key}/again`, { method: 'POST', body: { to } }), r => `Sent to ${r.to}`);
  return <Card title={`Emails sent to ${x.contactDetails?.fullname}`}><DataTable rows={rows} empty="No emails yet" columns={[{ key: 's', title: 'Subject', render: e => <>{e.text ? <button className="link" onClick={() => setOpen(e)}>{e.subject}</button> : e.about}{e.documents?.length > 0 && <div className="sub">With {e.documents.join(', ')}</div>}{e.status === 'failed' && <div className="error">Not sent: {e.error}</div>}</> }, { key: 'a', title: 'Sent', render: e => <>{when(e.at)}<div className="sub">{e.to}</div></> },
    { key: 'x', title: '', render: e => e.key && <span className="actions"><button className="btn ghost sm" disabled={busy} onClick={() => again(e, 'me')}>Send to myself</button><button className="btn ghost sm" disabled={busy} onClick={() => again(e)}>Send again</button></span> }]} />
    {open && <Modal wide title={open.subject} onClose={() => setOpen(null)}><p className="sub">To {open.to}, {when(open.at)}, by {open.by}</p><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{open.text}</p></Modal>}</Card>;
}
