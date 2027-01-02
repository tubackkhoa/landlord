import { useState } from 'react';
import { Badge, Button, Form, Modal } from '../../components/ui';
import { api, fmtDate } from '../../lib/api';
import { f, req } from './TenantForm';

const ANSWERS = {
  lived: 'Lived at the address',
  from: 'Moved in',
  until: 'Moved out',
  rent: 'Monthly rent (£)',
  late: 'Rent paid late',
  damage: 'Damage or deductions',
  condition: 'Kept in good condition',
  again: 'Would rent to them again',
  notes: 'Notes',
  employed: 'Works there',
  position: 'Job title',
  contract: 'Contract',
  basis: 'Hours',
  since: 'Started on',
  income: 'Yearly income (£)',
  bonus: 'Bonus a year (£)',
};

export function Referee({ kind, name, contact, r, act, busy, at, decided }) {
  const x = r.referees?.[kind] || {},
    known = x.email || (/@/.test(contact || '') ? contact : ''),
    [open, setOpen] = useState(false);
  const send = email =>
    act(
      () => api(`${at}/referee`, { method: 'POST', body: { kind, email } }),
      o => `Sent to ${o.sentTo}`,
    );
  return (
    <div className="person">
      <div style={{ flex: 1 }}>
        <b>
          {kind === 'landlord' ? 'Current landlord' : 'Employer'}: {name}
        </b>
        <div className="sub">{contact}</div>
        {x.completedAt ? (
          <>
            <Badge tone="green">
              Answered {fmtDate(x.completedAt)} by {x.filledInBy}
            </Badge>
            {Object.entries(x.answers)
              .filter(([, y]) => y)
              .map(([k, y]) => (
                <div key={k} className="sub">
                  {ANSWERS[k]}: <b>{['from', 'until', 'since'].includes(k) ? fmtDate(y) : y}</b>
                </div>
              ))}
          </>
        ) : (
          <div className="sub">
            {x.sentAt ? `Asked on ${fmtDate(x.sentAt)} (${x.email}). No answer yet.` : 'Not asked yet'}
          </div>
        )}
      </div>
      {!x.completedAt && !decided && (
        <Button variant="outline" disabled={busy} onClick={() => setOpen(true)}>
          {x.sentAt ? 'Ask again' : 'Ask for a reference'}
        </Button>
      )}
      {open && (
        <Modal title="Ask for a reference" onClose={() => setOpen(false)}>
          <p>They get a link to a short form. It says who the tenant is, not their income or documents.</p>
          <Form
            initial={{ email: known }}
            submitLabel="Send"
            fields={[f('email', 'Their email', 'email', req)]}
            onSubmit={async v => {
              setOpen(false);
              await send(v.email);
            }}
          />
        </Modal>
      )}
    </div>
  );
}
