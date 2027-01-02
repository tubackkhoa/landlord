import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FREQUENCY } from '../../../shared/tenancy';
import { useSession } from '../../auth/session';
import { readFile } from '../../components/crud/fields';
import { Badge, Button, Card, Field, Form, Modal } from '../../components/ui';
import { useAct } from '../../components/useAct';
import { api, base, fmtDate, money, SERVICE_LEVEL, TENANCY_TYPES, titleCase } from '../../lib/api';
import { Open, Row } from './parts';

export function AgreementCard({ t, reload, onUpload }) {
  const { act, busy, message } = useAct(reload),
    nav = useNavigate(),
    a = (t.detail?.files || []).findLast(f => f.type === 'agreement'),
    L = t.letter || {},
    ours = !!t.detail?.main?.addedBy;
  const { session } = useSession(),
    [sign, setSign] = useState(false),
    forLandlord = t.detail?.main?.terms?.countersigner === 'agent' && t.tenancy.landlordSigningContract === false,
    mine = t.detail?.agentSignature;
  const people = [
      ...(forLandlord
        ? [!!mine]
        : t.tenancy.landlordSigningContract === false
          ? []
          : (t.tenancy.landlords || []).map(l => l.signed)),
      ...(t.detail?.tenants || []).map(x => x.allSigned),
    ],
    signed = people.filter(Boolean).length,
    over = t.tenancy.stage === 6;
  return (
    <Card
      title="Tenancy agreement"
      extra={
        a && (
          <Badge tone={signed === people.length ? 'green' : 'amber'}>
            {signed} of {people.length} signed
          </Badge>
        )
      }
    >
      {a ? (
        <p>
          <b>{a.fileName}</b>
          <span className="sub">
            {' '}
            · {a.written ? 'written from your template' : 'uploaded'} {a.addedAt && fmtDate(a.addedAt)}
          </span>
        </p>
      ) : (
        <p className="muted">
          {t.detail?.main?.tenancyAgreementTemplateName
            ? `Made in the old system (${t.detail.main.tenancyAgreementTemplateName}).`
            : 'No agreement yet. Write it from your template, or upload your own.'}
        </p>
      )}
      {L.changed && (
        <p className="alert" role="status">
          The tenancy changed after this agreement was written. Write it again before people sign.
        </p>
      )}
      {ours && !L.ready && !over && (
        <p className="muted">
          To write agreements here, an agency admin first reads and saves the template.{' '}
          <button className="link" onClick={() => nav(`${base}/agent-manage-company/letter-templates`)}>
            Open the template
          </button>
        </p>
      )}
      {message}
      <Row>
        {a && <Open href={`/api/files/${a.fileId}`}>View agreement</Open>}
        {a && signed > 0 && <Open href={`/api/tenancies/${t.id}/letters/signatures`}>Signature record</Open>}
        {ours && !over && <Open href={`/api/tenancies/${t.id}/letters/agreement`}>View draft</Open>}
        {ours && !over && !signed && (
          <Button
            disabled={busy || !L.ready}
            onClick={() =>
              (!a || confirm('Write a new agreement? It replaces the one the tenants and landlord see now.')) &&
              act(
                () => api(`/tenancies/${t.id}/letters/agreement`, { method: 'POST' }),
                t.tenancy.stage === 5
                  ? 'The agreement is ready to be signed'
                  : 'The agreement is written. People can sign it from final signing on',
              )
            }
          >
            {busy ? 'Writing…' : a ? 'Write again' : 'Write agreement'}
          </Button>
        )}
        {!over && !signed && (
          <Button variant="outline" onClick={onUpload}>
            Upload
          </Button>
        )}
        {forLandlord && a && t.tenancy.stage === 5 && !mine && (
          <Button onClick={() => setSign(true)}>Sign for the landlord</Button>
        )}
      </Row>
      {sign && (
        <Modal title="Sign for the landlord" onClose={() => setSign(false)}>
          <p>By typing your full name you confirm that you have read the agreement and may sign it for the landlord.</p>
          <Form
            submitLabel="Sign agreement"
            fields={[{ name: 'name', label: `Type your full name (${session.user.name})`, required: true }]}
            onSubmit={async v => {
              await api(`/tenancies/${t.id}/countersign`, { method: 'POST', body: { ...v, fileId: a.fileId } });
              setSign(false);
              reload();
            }}
          />
        </Modal>
      )}
    </Card>
  );
}

export function GuideCard({ t, reload }) {
  const { act, busy, message } = useAct(reload),
    [open, setOpen] = useState(false),
    g = (t.detail?.files || []).findLast(f => f.type === 'guide'),
    over = t.tenancy.stage === 6;
  const send = body =>
    act(
      () => api(`/tenancies/${t.id}/guide`, { method: 'POST', body }),
      r =>
        r.failed.length
          ? `Saved, but not emailed to ${r.failed.join(', ')}`
          : r.emailed.length
            ? `Saved and sent to ${r.emailed.join(', ')}`
            : 'Saved. The tenants see it in their account',
    ).then(good => good && setOpen(false));
  return (
    <Card title="Tenancy guide">
      <p>
        {g ? (
          <b>{g.fileName}</b>
        ) : (
          <span className="muted">None yet. Your agency's guide is added when you contact the tenants.</span>
        )}
        {t.detail?.guideRevision && <span className="sub"> · changed on {fmtDate(t.detail.guideRevision.at)}</span>}
      </p>
      {message}
      <Row>
        {g?.fileUrl && <Open href={g.fileUrl}>View</Open>}
        {!over && (
          <Button variant="outline" onClick={() => setOpen(true)}>
            Change the guide
          </Button>
        )}
      </Row>
      {open && (
        <Modal title="Change the Tenancy Guide" onClose={() => setOpen(false)}>
          <p>Tenants who already signed the old guide have to sign the new one.</p>
          {message}
          <Form
            submitLabel="Use this guide"
            fields={[
              {
                name: 'file',
                label: 'New guide (PDF, image or Word)',
                type: 'file',
                required: true,
                accept: '.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx',
              },
            ]}
            onSubmit={async v => send({ fileName: v.file.name, data: await readFile(v.file) })}
          />
          <p>
            <button className="link" disabled={busy} onClick={() => send({})}>
              Use the agency's current guide instead
            </button>
          </p>
        </Modal>
      )}
    </Card>
  );
}

const yes = v => (v ? 'Yes' : 'No');

export function TermsCards({ t, onEdit }) {
  const x = t.tenancy,
    d = t.detail || {},
    m = d.main || {},
    r = m.rentDetails || {},
    dep = d.deposit || {},
    T = m.terms || {},
    edit = (
      <Button variant="outline" onClick={onEdit}>
        Edit
      </Button>
    ),
    freq = FREQUENCY[r.paymentFrequency] || FREQUENCY['every-calendar-month'];
  const list = (a, none) =>
    a?.length ? (
      a.map((c, i) => (
        <div key={i} className="kv">
          {c.title && <div className="label">{c.title}</div>}
          {c.description || c.text}
        </div>
      ))
    ) : (
      <p className="muted">{none}</p>
    );
  return (
    <div className="grid c2">
      <Card title="Term" extra={edit}>
        <Field label="Tenancy ID">{x.id}</Field>
        <Field label="Type">{TENANCY_TYPES[x.type] || titleCase(x.type)}</Field>
        <Field label="Contract type">{SERVICE_LEVEL[x.serviceLevel] || x.serviceLevel}</Field>
        <Field label="Start date">{fmtDate(x.startDate)}</Field>
        {x.endDate && <Field label="Contract end date">{fmtDate(x.endDate)}</Field>}
        <Field label="Tenancy end date">{x.tenancyEndDate ? fmtDate(x.tenancyEndDate) : 'Not known'}</Field>
        <Field label="Renewal">{yes(x.isRenewal)}</Field>
        <Field label="Permitted occupiers">{m.occupiers?.length ? m.occupiers.join(', ') : 'None'}</Field>
      </Card>
      <Card title="Rent details" extra={edit}>
        <Field label="Rent amount">{money(r.paymentFrequency && r.amount ? r.amount : m.monthlyRentalAmount)}</Field>
        <Field label="How often rent is paid">{freq}</Field>
        {freq !== FREQUENCY['every-calendar-month'] && (
          <Field label="That is, per month">{money(m.monthlyRentalAmount)}</Field>
        )}
        <Field label="Rent is due on">{titleCase(r.dayOfMonth || '') || '-'}</Field>
        <Field label="First payment">
          {T.firstPayment > 0 ? `${money(T.firstPayment, false)} (shorter first period)` : 'Same as the others'}
          {T.firstPaymentDate && `, on ${fmtDate(T.firstPaymentDate)}`}
        </Field>
        <Field label="Payment reference">{m.standingOrderReference}</Field>
        <Field label="Annual rent">{money(m.annualRentalAmount)}</Field>
      </Card>
      <Card title="Deposit" extra={edit}>
        <Field label="Kind of deposit">
          {{ TRADITIONAL: 'Traditional deposit', ALTERNATIVE: 'Other deposit alternative', NONE: 'No deposit' }[
            dep.type
          ] || dep.type}
        </Field>
        {dep.type !== 'NONE' && (
          <>
            <Field label="Amount">{money(dep.amount, false)}</Field>
            <Field label="Deposit scheme">{dep.provider}</Field>
            <Field label="Looked after by">{dep.holder}</Field>
            <Field label="Protected on">{dep.registeredDate ? fmtDate(dep.registeredDate) : 'Not yet'}</Field>
          </>
        )}
        <Field label="Holding deposit">
          {m.holdingDepositTotalAmount?.amount > 0 ? money(m.holdingDepositTotalAmount) : 'None'}
          {T.holdingDepositDeadline && `, deadline ${fmtDate(T.holdingDepositDeadline)}`}
        </Field>
        <Field label="Move-in payment">
          {d.moveIn?.receivedAt
            ? `Received ${fmtDate(d.moveIn.receivedAt)}, recorded by ${d.moveIn.receivedBy}`
            : 'Not recorded'}
        </Field>
      </Card>
      <Card title="Agreement" extra={edit}>
        <Field label="Signed for the landlord by">{T.countersigner === 'agent' ? 'Agent' : 'Landlord'}</Field>
        <Field label="Bills paid by the landlord or agent">{T.billsManaged ? T.billsNote || 'Yes' : 'No'}</Field>
        <Field label="Pets allowed">{yes(m.petsAllowed)}</Field>
        {m.tenancyAgreementTemplateName && (
          <Field label="Template in the old system">{m.tenancyAgreementTemplateName}</Field>
        )}
      </Card>
      <Card title="Additional clauses" extra={edit}>
        {list(m.additionalClauses, 'None')}
      </Card>
      <Card title="Special conditions" extra={edit}>
        {list(m.specialConditions, 'None')}
      </Card>
    </div>
  );
}
