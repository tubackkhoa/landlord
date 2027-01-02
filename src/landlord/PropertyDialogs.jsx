import { useState } from 'react';
import { readFile } from '../components/crud/fields';
import { Button, Modal } from '../components/ui';
import { useSave } from '../components/useSave';
import { api, fmtDate } from '../lib/api';
import { DOCS } from './common';

export function InsuranceModal({ initial, onSave, onClose }) {
  const { save, busy, error } = useSave();
  const [v, setV] = useState({
    insuranceInPlace: initial?.insuranceInPlace ?? true,
    expiryDate: initial?.expiryDate?.slice(0, 10) || '',
    noPolicyReason: initial?.noPolicyReason || '',
  });
  return (
    <Modal title="Building & Contents Insurance" onClose={onClose}>
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          save(() => onSave({ ...v, expiryDate: v.insuranceInPlace ? v.expiryDate || null : null }));
        }}
      >
        <b>Do you have buildings and contents insurance in place for this property?</b>
        <label className="check">
          <input type="radio" checked={v.insuranceInPlace} onChange={() => setV({ ...v, insuranceInPlace: true })} />{' '}
          Yes
        </label>
        <label className="check">
          <input type="radio" checked={!v.insuranceInPlace} onChange={() => setV({ ...v, insuranceInPlace: false })} />{' '}
          No
        </label>
        {v.insuranceInPlace ? (
          <label>
            <span>Policy expiry date</span>
            <input
              className="input"
              type="date"
              min={new Date().toISOString().slice(0, 10)}
              value={v.expiryDate}
              onChange={e => setV({ ...v, expiryDate: e.target.value })}
            />
          </label>
        ) : (
          <label>
            <span>Reason (optional)</span>
            <input
              className="input"
              value={v.noPolicyReason}
              onChange={e => setV({ ...v, noPolicyReason: e.target.value })}
            />
          </label>
        )}
        {error}
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      </form>
    </Modal>
  );
}

export function UploadModal({ type, onSave, onClose }) {
  const { save, busy, error } = useSave();
  const [file, setFile] = useState(null);
  const [expiresAt, setExp] = useState('');
  return (
    <Modal title={`Upload ${DOCS[type]?.[0] || type} certificate`} onClose={onClose}>
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          save(async () => onSave({ fileName: file.name, expiresAt, data: await readFile(file) }));
        }}
      >
        <label>
          <span>Certificate (PDF or image, up to 10 MB)</span>
          <input
            className="input"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp"
            required
            onChange={e => setFile(e.target.files[0])}
          />
        </label>
        <label>
          <span>Expiry date</span>
          <input
            className="input"
            type="date"
            min={new Date().toISOString().slice(0, 10)}
            required
            value={expiresAt}
            onChange={e => setExp(e.target.value)}
          />
        </label>
        <p className="muted">Your agent can open this file.</p>
        {error}
        <Button type="submit" disabled={busy}>
          Upload
        </Button>
      </form>
    </Modal>
  );
}

// Only for a home that the landlord manages (let only). The agent gets it; nothing is sent to suppliers or tenants
export function MoveOut({ pid, tenancies, reload }) {
  const [open, setOpen] = useState(false),
    [review, setReview] = useState(false),
    [v, setV] = useState({}),
    { save, busy, error } = useSave();
  const start = () => {
      setV({ tenancyId: tenancies[0].id, moveDate: '', suppliers: '' });
      setReview(false);
      setOpen(true);
    },
    t = tenancies.find(x => x.id === v.tenancyId);
  const WHO = { agent: 'I would like my agent to tell them', landlord: 'I will tell them myself' };
  return (
    <>
      <p>
        <Button onClick={start}>Add a move out</Button>
      </p>
      {open && (
        <Modal title="Add a move out" onClose={() => setOpen(false)}>
          {!review ? (
            <form
              className="form"
              onSubmit={e => {
                e.preventDefault();
                setReview(true);
              }}
            >
              {tenancies.length > 1 && (
                <label>
                  <span>Who is moving out?</span>
                  <select
                    className="input"
                    value={v.tenancyId}
                    onChange={e => setV({ ...v, tenancyId: +e.target.value })}
                  >
                    {tenancies.map(x => (
                      <option key={x.id} value={x.id}>
                        {[x.bedroom && `Room ${x.bedroom}`, x.tenants.join(', ')].filter(Boolean).join(': ')}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                <span>Move out date</span>
                <input
                  className="input"
                  type="date"
                  required
                  min={t?.startDate?.slice(0, 10)}
                  value={v.moveDate}
                  onChange={e => setV({ ...v, moveDate: e.target.value })}
                />
              </label>
              <b>Who tells the council and the gas, electricity and water suppliers?</b>
              {Object.entries(WHO).map(([k, l]) => (
                <label key={k} className="check">
                  <input
                    type="radio"
                    name="suppliers"
                    required
                    checked={v.suppliers === k}
                    onChange={() => setV({ ...v, suppliers: k })}
                  />{' '}
                  {l}
                </label>
              ))}
              <Button type="submit">Continue</Button>
            </form>
          ) : (
            <>
              <p>
                Moving out on <b>{fmtDate(v.moveDate)}</b>: {t?.tenants.join(', ')}
              </p>
              <p>Council and suppliers: {WHO[v.suppliers]}.</p>
              <p className="muted">This tells your agent. It does not end the tenancy or give notice to the tenants.</p>
              {error}
              <div className="actions">
                <Button
                  disabled={busy}
                  onClick={() =>
                    save(async () => {
                      await api(`/landlord/property/${pid}/move-out`, { method: 'POST', body: v });
                      setOpen(false);
                      reload();
                    })
                  }
                >
                  Add move out
                </Button>
                <Button variant="ghost" onClick={() => setReview(false)}>
                  Back
                </Button>
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
