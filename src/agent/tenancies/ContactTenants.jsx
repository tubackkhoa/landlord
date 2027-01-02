// The pause before tenants hear anything: the agent checks the details and documents, then sends the first email.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Modal } from '../../components/ui';
import { addr, api, base, fmtDate, money, useApi } from '../../lib/api';

const STATUS = {
  ready: ['green', 'Attached'],
  missing: ['red', 'Missing'],
  expired: ['red', 'Expired'],
  link: ['amber', 'GOV.UK link'],
  later: ['grey', 'Later'],
  optional: ['grey', 'Not added'],
};
const CERTIFICATES = ['epc-certificate', 'eicr-certificate', 'gas-certificate'];

export function ContactTenants({ t, crud, version, onClose, onSent }) {
  const { data: list, error, reload } = useApi(`/tenancies/${t.id}/checklist`, { v: version }),
    { data: mail } = useApi('/gmail/status');
  const [checked, setChecked] = useState(false),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('');
  const d = t.detail || {},
    m = d.main || {},
    tenants = d.tenants || [],
    again = d.emails?.some(e => e.status === 'sent');
  const missing = (list || []).filter(x => ['missing', 'expired'].includes(x.status));
  const add = x =>
    CERTIFICATES.includes(x.key)
      ? crud.add('documents', { propertyId: t.property.id, fileType: x.key })
      : crud.add('tenancy_documents', { tenancyId: t.id, type: x.key });
  const send = async () => {
    setBusy(true);
    setErr('');
    try {
      const { results } = await api(`/tenancies/${t.id}/emails`, { method: 'POST' }),
        failed = results.filter(r => r.status === 'failed');
      onSent();
      if (!failed.length) return onClose();
      setErr(`Not sent to ${failed.map(r => `${r.to} (${r.error})`).join(', ')}`);
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };
  const row = (label, value) => (
    <div className="kv">
      <div className="label">{label}</div>
      {value}
    </div>
  );
  return (
    <Modal
      wide
      title={again ? 'Contact tenants again' : 'Check the details, then contact the tenants'}
      onClose={onClose}
    >
      <div className="grid c2 contact-check">
        <div>
          {row('Property', addr(t.property.address))}
          {row('Start date', fmtDate(t.tenancy.startDate))}
          {row('Landlord', t.landlords.map(l => l.name).join(', ') || 'None')}
        </div>
        <div>
          {row('Monthly rent', money(m.monthlyRentalAmount))}
          {row(
            'Security deposit',
            `${money(d.deposit?.amount || 0, false)}${d.deposit?.provider ? `, held with ${d.deposit.provider}` : ''}`,
          )}
          {m.holdingDepositTotalAmount?.amount > 0 && row('Holding deposit', money(m.holdingDepositTotalAmount))}
        </div>
      </div>
      {row(
        'Tenants',
        tenants.map(x => (
          <div key={x.id}>
            <b>{x.contactDetails?.fullname}</b> · {x.email} · {x.contactDetails?.phone || 'no phone number'}
          </div>
        )),
      )}
      <p>
        <button
          type="button"
          className="btn outline sm"
          onClick={() => {
            onClose();
            crud.edit('tenancies', t);
          }}
        >
          Something is wrong: edit the tenancy
        </button>
      </p>
      <h3>Documents for the tenants</h3>
      {error && (
        <p className="error" role="alert">
          {error.message}{' '}
          <button className="link" onClick={reload}>
            Try again
          </button>
        </p>
      )}
      {(list || []).map(x => (
        <div key={x.key} className="reminder doc-row">
          <span>
            <b>{x.label}</b>
            <div className="sub">{x.files.join(', ') || x.note}</div>
          </span>
          <Badge tone={STATUS[x.status][0]}>{STATUS[x.status][1]}</Badge>
          {x.key !== 'other' && (
            <button type="button" className="btn ghost sm" onClick={() => add(x)}>
              {x.files.length ? 'Replace' : 'Add'}
            </button>
          )}
        </div>
      ))}
      {missing.length > 0 && (
        <p className="alert" role="status">
          {missing.length} document{missing.length > 1 ? 's' : ''} the law asks for {missing.length > 1 ? 'are' : 'is'}{' '}
          missing or expired. You can still send the email, but give the tenants the rest in time.
        </p>
      )}
      <label className="check">
        <input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} /> I have checked that
        these details are correct
      </label>
      {mail && !mail.ready && (
        <p className="error">
          To email tenants, <Link to={`${base}/agent-manage-company/integrations`}>connect Gmail</Link> first.
        </p>
      )}
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      <p style={{ display: 'flex', gap: 10, marginBottom: 0 }}>
        <Button disabled={!checked || busy || !mail?.ready || !tenants.length} onClick={send}>
          {busy ? 'Sending…' : 'Send to tenants'}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Not yet
        </Button>
      </p>
    </Modal>
  );
}
