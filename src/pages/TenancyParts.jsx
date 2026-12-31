// The cards of the tenancy page: offer notice, agreement, guide, people and log. Server: letters.js, offers.js, tenancy-people.js.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card, DataTable, Field, Form, Modal } from '../components/ui';
import { readFile } from '../components/crud';
import { sentTo, useAct } from '../components/useAct';
import { api, base, fmtDate, money, SERVICE_LEVEL, TENANCY_TYPES, titleCase, useApi } from '../lib/api';
import { useSession } from '../auth/session';
import { FREQUENCY } from '../lib/tenancy';

const Row = ({ children }) => <div className="actions">{children}</div>;
const Open = ({ href, children }) => <a className="btn outline" href={href} target="_blank" rel="noreferrer">{children}</a>;
const OFFER = { accepted: ['green', 'Accepted'], refused: ['red', 'Refused'] };

export function OfferCard({ t, reload }) {
  const { act, busy, message } = useAct(reload), o = t.detail?.offer, over = [6, 7].includes(t.tenancy.stage);
  if (!t.detail?.main?.addedBy) return null;
  return (
    <Card title="Offer notice" extra={o?.answer && <Badge tone={OFFER[o.answer][0]}>{OFFER[o.answer][1]}</Badge>}>
      <p>{!o?.sentAt ? "The offer notice hasn't been sent yet. The landlord can accept or refuse it in their account." : o.answer ? `${o.answeredBy} ${o.answer} the offer on ${fmtDate(o.answeredAt)}.` : `Sent on ${fmtDate(o.sentAt)} by ${o.sentBy}. Waiting for the landlord's answer.`}</p>
      {o?.note && <p className="muted">They wrote: {o.note}</p>}{message}
      <Row>{o?.fileId && <Open href={`/api/files/${o.fileId}`}>View offer notice</Open>}{!over && <Open href={`/api/tenancies/${t.id}/letters/offer`}>View draft</Open>}
        {!over && <Button disabled={busy} onClick={() => confirm(o?.answer ? 'Send a new offer notice? The landlord has to answer again.' : 'Email the offer notice to the landlord?') && act(() => api(`/tenancies/${t.id}/offer`, { method: 'POST' }).then(sentTo), x => x)}>{busy ? 'Sending…' : o?.sentAt ? 'Send again with the current details' : 'Send offer notice'}</Button>}</Row>
    </Card>
  );
}

export function AgreementCard({ t, reload, onUpload }) {
  const { act, busy, message } = useAct(reload), nav = useNavigate(), a = (t.detail?.files || []).findLast(f => f.type === 'agreement'), L = t.letter || {}, ours = !!t.detail?.main?.addedBy;
  const { session } = useSession(), [sign, setSign] = useState(false), forLandlord = t.detail?.main?.terms?.countersigner === 'agent' && t.tenancy.landlordSigningContract === false, mine = t.detail?.agentSignature;
  const people = [...(forLandlord ? [!!mine] : t.tenancy.landlordSigningContract === false ? [] : (t.tenancy.landlords || []).map(l => l.signed)), ...(t.detail?.tenants || []).map(x => x.allSigned)], signed = people.filter(Boolean).length, over = t.tenancy.stage === 6;
  return (
    <Card title="Tenancy agreement" extra={a && <Badge tone={signed === people.length ? 'green' : 'amber'}>{signed} of {people.length} signed</Badge>}>
      {a ? <p><b>{a.fileName}</b><span className="sub"> · {a.written ? 'written from your template' : 'uploaded'} {a.addedAt && fmtDate(a.addedAt)}</span></p> : <p className="muted">{t.detail?.main?.tenancyAgreementTemplateName ? `Made in the old system (${t.detail.main.tenancyAgreementTemplateName}).` : 'No agreement yet. Write it from your template, or upload your own.'}</p>}
      {L.changed && <p className="alert" role="status">The tenancy changed after this agreement was written. Write it again before people sign.</p>}
      {ours && !L.ready && !over && <p className="muted">To write agreements here, an agency admin first reads and saves the template. <button className="link" onClick={() => nav(`${base}/agent-manage-company/letter-templates`)}>Open the template</button></p>}{message}
      <Row>{a && <Open href={`/api/files/${a.fileId}`}>View agreement</Open>}{a && signed > 0 && <Open href={`/api/tenancies/${t.id}/letters/signatures`}>Signature record</Open>}{ours && !over && <Open href={`/api/tenancies/${t.id}/letters/agreement`}>View draft</Open>}
        {ours && !over && !signed && <Button disabled={busy || !L.ready} onClick={() => (!a || confirm('Write a new agreement? It replaces the one the tenants and landlord see now.')) && act(() => api(`/tenancies/${t.id}/letters/agreement`, { method: 'POST' }), t.tenancy.stage === 5 ? 'The agreement is ready to be signed' : 'The agreement is written. People can sign it from final signing on')}>{busy ? 'Writing…' : a ? 'Write again' : 'Write agreement'}</Button>}
        {!over && !signed && <Button variant="outline" onClick={onUpload}>Upload</Button>}
        {forLandlord && a && t.tenancy.stage === 5 && !mine && <Button onClick={() => setSign(true)}>Sign for the landlord</Button>}</Row>
      {sign && <Modal title="Sign for the landlord" onClose={() => setSign(false)}><p>By typing your full name you confirm that you have read the agreement and may sign it for the landlord.</p>
        <Form submitLabel="Sign agreement" fields={[{ name: 'name', label: `Type your full name (${session.user.name})`, required: true }]} onSubmit={async v => { await api(`/tenancies/${t.id}/countersign`, { method: 'POST', body: { ...v, fileId: a.fileId } }); setSign(false); reload(); }} /></Modal>}
    </Card>
  );
}

export function GuideCard({ t, reload }) {
  const { act, busy, message } = useAct(reload), [open, setOpen] = useState(false), g = (t.detail?.files || []).findLast(f => f.type === 'guide'), over = t.tenancy.stage === 6;
  const send = body => act(() => api(`/tenancies/${t.id}/guide`, { method: 'POST', body }), r => (r.failed.length ? `Saved, but not emailed to ${r.failed.join(', ')}` : r.emailed.length ? `Saved and sent to ${r.emailed.join(', ')}` : 'Saved. The tenants see it in their account')).then(good => good && setOpen(false));
  return (
    <Card title="Tenancy guide">
      <p>{g ? <b>{g.fileName}</b> : <span className="muted">None yet. Your agency's guide is added when you contact the tenants.</span>}{t.detail?.guideRevision && <span className="sub"> · changed on {fmtDate(t.detail.guideRevision.at)}</span>}</p>{message}
      <Row>{g?.fileUrl && <Open href={g.fileUrl}>View</Open>}{!over && <Button variant="outline" onClick={() => setOpen(true)}>Change the guide</Button>}</Row>
      {open && <Modal title="Change the Tenancy Guide" onClose={() => setOpen(false)}><p>Tenants who already signed the old guide have to sign the new one.</p>{message}
        <Form submitLabel="Use this guide" fields={[{ name: 'file', label: 'New guide (PDF, image or Word)', type: 'file', required: true, accept: '.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx' }]} onSubmit={async v => send({ fileName: v.file.name, data: await readFile(v.file) })} />
        <p><button className="link" disabled={busy} onClick={() => send({})}>Use the agency's current guide instead</button></p></Modal>}
    </Card>
  );
}

export function StaffRow({ t, what, label, name, reload }) {
  const [open, setOpen] = useState(false), { data } = useApi(open ? '/options/agents' : null);
  return <div className="kv"><div className="label">{label}</div>{name || '-'} <button className="link" onClick={() => setOpen(true)}>Edit</button>
    {open && data && <Modal title={label} onClose={() => setOpen(false)}><p className="muted">{what === 'createdBy' ? 'The person who set up the tenancy. They are not always the one who looks after it.' : 'The person who looks after this tenancy from day to day.'}</p>
      <Form submitLabel="Confirm" fields={[{ name: 'agent', label: 'User', type: 'select', required: true, options: data.agents.map(a => [a.id, a.label]) }]} onSubmit={async v => { await api(`/tenancies/${t.id}/staff`, { method: 'PUT', body: { [what]: +v.agent } }); setOpen(false); reload(); }} /></Modal>}</div>;
}

export function RentShares({ t, onClose, reload }) {
  const list = t.detail?.tenants || [], rent = (t.detail?.main?.monthlyRentalAmount?.amount ?? 0) / 100, own = list.some(x => x.rentShare != null);
  const [custom, setCustom] = useState(own), [v, setV] = useState(t.rentShares), { act, busy, message } = useAct(reload), total = list.reduce((n, x) => n + Math.round((+v[x.id] || 0) * 100), 0) / 100;
  const save = e => { e.preventDefault(); act(() => api(`/tenancies/${t.id}/rent-shares`, { method: 'PUT', body: { shares: custom ? v : null } })).then(good => good && onClose()); };
  return (
    <Modal title="Adjust rent shares" onClose={onClose}><form className="form" onSubmit={save}>
      <p>How is the rent of {money(rent, false)} a month split?</p>
      <label className="check"><input type="radio" checked={!custom} onChange={() => setCustom(false)} /> Split evenly: each tenant pays the same</label><label className="check"><input type="radio" checked={custom} onChange={() => setCustom(true)} /> Set an amount for each tenant</label>
      {custom && list.map(x => <label key={x.id}><span>{x.contactDetails?.fullname} (needs about {money((+v[x.id] || 0) * 30, false)} a year)</span><input className="input" type="number" step="0.01" min="0" required value={v[x.id]} onChange={e => setV({ ...v, [x.id]: e.target.value })} /></label>)}
      {custom && <p className={total === rent ? 'muted' : 'error'}>Together {money(total, false)}{total !== rent && `, that is ${money(Math.abs(rent - total), false)} ${total < rent ? 'too little' : 'too much'}`}</p>}
      {message}<Button type="submit" disabled={busy || (custom && total !== rent)}>Save split</Button></form></Modal>
  );
}
export function Occupiers({ t, onClose, reload }) {
  const [list, setList] = useState(t.detail?.main?.occupiers?.length ? t.detail.main.occupiers : ['']), { act, busy, message } = useAct(reload);
  return (
    <Modal title="Permitted occupiers" onClose={onClose}><p>People who live there without being a tenant, for example children.</p>
      <form className="form" onSubmit={e => { e.preventDefault(); act(() => api(`/tenancies/${t.id}`, { method: 'PUT', body: { occupiers: list } })).then(good => good && onClose()); }}>
        {list.map((x, i) => <div key={i} className="actions"><input className="input" aria-label={`Name ${i + 1}`} placeholder="Full name" value={x} onChange={e => setList(list.map((y, j) => (j === i ? e.target.value : y)))} /><button type="button" className="btn ghost sm" onClick={() => setList(list.filter((_, j) => j !== i))}>Remove</button></div>)}
        <div><button type="button" className="btn outline sm" onClick={() => setList([...list, ''])}>Add another</button></div>{message}<Button type="submit" disabled={busy}>Save</Button></form></Modal>
  );
}

export function ReportCard({ t, reload }) {
  const { act, busy, message } = useAct(reload), [open, setOpen] = useState(false), r = t.detail?.report; if (!Object.values(t.portal || {}).some(p => p.references?.submittedAt)) return null;
  const send = signOff => act(() => api(`/tenancies/${t.id}/reference-report`, { method: 'POST', body: { signOff } }).then(sentTo), x => x).then(good => good && setOpen(false));
  return (
    <Card title="Reference report for the landlord" extra={r?.approvedAt && <Badge tone="green">Approved</Badge>}>
      <p>{r?.approvedAt ? `${r.approvedBy} approved it on ${fmtDate(r.approvedAt)}.` : r?.sentAt ? `Sent on ${fmtDate(r.sentAt)}.${r.signOff ? ' Waiting for approval.' : ''}` : 'The outcome of each check, without ID or bank papers.'}</p>{message}
      <Row><Open href={`/api/tenancies/${t.id}/reference-report`}>View report</Open><Button onClick={() => setOpen(true)}>Send report to landlord</Button></Row>
      {open && <Modal title="Send the reference report" onClose={() => setOpen(false)}><p>What does the landlord have to do?</p>{message}<Row><Button disabled={busy} onClick={() => send(false)}>Only read it</Button><Button disabled={busy} variant="outline" onClick={() => send(true)}>Read and approve it</Button></Row></Modal>}
    </Card>
  );
}

export function CancelCard({ t }) {
  const nav = useNavigate(), [open, setOpen] = useState(false), [email, setEmail] = useState(true), { act, busy, message } = useAct(); if (t.tenancy.stage === 6) return null;
  return (
    <Card title="Cancel the tenancy offer"><p className="muted">For when the tenancy does not go ahead.</p><Button variant="ghost" onClick={() => setOpen(true)}>Cancel tenancy offer</Button>
      {open && <Modal title="Cancel offer" onClose={() => setOpen(false)}><p>The tenancy is removed, with its documents, references and signatures. This cannot be undone.</p>
        <label className="check"><input type="checkbox" checked={email} onChange={e => setEmail(e.target.checked)} /> Email the tenants that it does not go ahead</label>{message}
        <Row><Button disabled={busy} onClick={() => act(() => api(`/tenancies/${t.id}/cancel`, { method: 'POST', body: { email } })).then(good => good && nav(`${base}/tenancies/open`))}>{busy ? 'Cancelling…' : 'Cancel offer'}</Button><Button variant="ghost" onClick={() => setOpen(false)}>Keep it</Button></Row></Modal>}
    </Card>
  );
}

export function ActivityLog({ t }) {
  const rows = (t.detail?.log || []).map((x, i) => ({ id: i, at: x.createdAt || x.date, who: x.user?.name || '-', what: (Array.isArray(x.eventMessage) ? x.eventMessage : [x.eventMessage]).filter(Boolean).join('. ').replace(/<[^>]+>/g, '') })).sort((a, b) => String(b.at).localeCompare(String(a.at)) || b.id - a.id);
  return <Card title="Activity log"><DataTable rows={rows} empty="Nothing yet" columns={[{ key: 'a', title: 'When', width: 170, render: x => (x.at ? new Date(x.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '-') }, { key: 'w', title: 'Who', width: 180, render: x => x.who }, { key: 't', title: 'What', render: x => x.what }]} /></Card>;
}

const yes = v => (v ? 'Yes' : 'No');
export function TermsCards({ t, onEdit }) {
  const x = t.tenancy, d = t.detail || {}, m = d.main || {}, r = m.rentDetails || {}, dep = d.deposit || {}, T = m.terms || {}, edit = <Button variant="outline" onClick={onEdit}>Edit</Button>, freq = FREQUENCY[r.paymentFrequency] || FREQUENCY['every-calendar-month'];
  const list = (a, none) => (a?.length ? a.map((c, i) => <div key={i} className="kv">{c.title && <div className="label">{c.title}</div>}{c.description || c.text}</div>) : <p className="muted">{none}</p>);
  return (
    <div className="grid c2">
      <Card title="Term" extra={edit}><Field label="Tenancy ID">{x.id}</Field><Field label="Type">{TENANCY_TYPES[x.type] || titleCase(x.type)}</Field><Field label="Contract type">{SERVICE_LEVEL[x.serviceLevel] || x.serviceLevel}</Field><Field label="Start date">{fmtDate(x.startDate)}</Field>
        {x.endDate && <Field label="Contract end date">{fmtDate(x.endDate)}</Field>}<Field label="Tenancy end date">{x.tenancyEndDate ? fmtDate(x.tenancyEndDate) : 'Not known'}</Field><Field label="Renewal">{yes(x.isRenewal)}</Field><Field label="Permitted occupiers">{m.occupiers?.length ? m.occupiers.join(', ') : 'None'}</Field></Card>
      <Card title="Rent details" extra={edit}><Field label="Rent amount">{money(r.paymentFrequency && r.amount ? r.amount : m.monthlyRentalAmount)}</Field><Field label="How often rent is paid">{freq}</Field>{freq !== FREQUENCY['every-calendar-month'] && <Field label="That is, per month">{money(m.monthlyRentalAmount)}</Field>}
        <Field label="Rent is due on">{titleCase(r.dayOfMonth || '') || '-'}</Field><Field label="First payment">{T.firstPayment > 0 ? `${money(T.firstPayment, false)} (shorter first period)` : 'Same as the others'}{T.firstPaymentDate && `, on ${fmtDate(T.firstPaymentDate)}`}</Field><Field label="Payment reference">{m.standingOrderReference}</Field><Field label="Annual rent">{money(m.annualRentalAmount)}</Field></Card>
      <Card title="Deposit" extra={edit}><Field label="Kind of deposit">{{ TRADITIONAL: 'Traditional deposit', ALTERNATIVE: 'Other deposit alternative', NONE: 'No deposit' }[dep.type] || dep.type}</Field>{dep.type !== 'NONE' && <><Field label="Amount">{money(dep.amount, false)}</Field><Field label="Deposit scheme">{dep.provider}</Field><Field label="Looked after by">{dep.holder}</Field><Field label="Protected on">{dep.registeredDate ? fmtDate(dep.registeredDate) : 'Not yet'}</Field></>}
        <Field label="Holding deposit">{m.holdingDepositTotalAmount?.amount > 0 ? money(m.holdingDepositTotalAmount) : 'None'}{T.holdingDepositDeadline && `, deadline ${fmtDate(T.holdingDepositDeadline)}`}</Field><Field label="Move-in payment">{d.moveIn?.receivedAt ? `Received ${fmtDate(d.moveIn.receivedAt)}, recorded by ${d.moveIn.receivedBy}` : 'Not recorded'}</Field></Card>
      <Card title="Agreement" extra={edit}><Field label="Signed for the landlord by">{T.countersigner === 'agent' ? 'Agent' : 'Landlord'}</Field><Field label="Bills paid by the landlord or agent">{T.billsManaged ? T.billsNote || 'Yes' : 'No'}</Field><Field label="Pets allowed">{yes(m.petsAllowed)}</Field>{m.tenancyAgreementTemplateName && <Field label="Template in the old system">{m.tenancyAgreementTemplateName}</Field>}</Card>
      <Card title="Additional clauses" extra={edit}>{list(m.additionalClauses, 'None')}</Card><Card title="Special conditions" extra={edit}>{list(m.specialConditions, 'None')}</Card>
    </div>
  );
}
