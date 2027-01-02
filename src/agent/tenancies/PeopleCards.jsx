import { useState } from 'react';
import { Button, Form, Modal } from '../../components/ui';
import { useAct } from '../../components/useAct';
import { api, money, useApi } from '../../lib/api';

export function StaffRow({ t, what, label, name, reload }) {
  const [open, setOpen] = useState(false),
    { data } = useApi(open ? '/options/agents' : null);
  return (
    <div className="kv">
      <div className="label">{label}</div>
      {name || '-'}{' '}
      <button className="link" onClick={() => setOpen(true)}>
        Edit
      </button>
      {open && data && (
        <Modal title={label} onClose={() => setOpen(false)}>
          <p className="muted">
            {what === 'createdBy'
              ? 'The person who set up the tenancy. They are not always the one who looks after it.'
              : 'The person who looks after this tenancy from day to day.'}
          </p>
          <Form
            submitLabel="Confirm"
            fields={[
              {
                name: 'agent',
                label: 'User',
                type: 'select',
                required: true,
                options: data.agents.map(a => [a.id, a.label]),
              },
            ]}
            onSubmit={async v => {
              await api(`/tenancies/${t.id}/staff`, { method: 'PUT', body: { [what]: +v.agent } });
              setOpen(false);
              reload();
            }}
          />
        </Modal>
      )}
    </div>
  );
}

export function RentShares({ t, onClose, reload }) {
  const list = t.detail?.tenants || [],
    rent = (t.detail?.main?.monthlyRentalAmount?.amount ?? 0) / 100,
    own = list.some(x => x.rentShare != null);
  const [custom, setCustom] = useState(own),
    [v, setV] = useState(t.rentShares),
    { act, busy, message } = useAct(reload),
    total = list.reduce((n, x) => n + Math.round((+v[x.id] || 0) * 100), 0) / 100;
  const save = e => {
    e.preventDefault();
    act(() => api(`/tenancies/${t.id}/rent-shares`, { method: 'PUT', body: { shares: custom ? v : null } })).then(
      good => good && onClose(),
    );
  };
  return (
    <Modal title="Adjust rent shares" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <p>How is the rent of {money(rent, false)} a month split?</p>
        <label className="check">
          <input type="radio" checked={!custom} onChange={() => setCustom(false)} /> Split evenly: each tenant pays the
          same
        </label>
        <label className="check">
          <input type="radio" checked={custom} onChange={() => setCustom(true)} /> Set an amount for each tenant
        </label>
        {custom &&
          list.map(x => (
            <label key={x.id}>
              <span>
                {x.contactDetails?.fullname} (needs about {money((+v[x.id] || 0) * 30, false)} a year)
              </span>
              <input
                className="input"
                type="number"
                step="0.01"
                min="0"
                required
                value={v[x.id]}
                onChange={e => setV({ ...v, [x.id]: e.target.value })}
              />
            </label>
          ))}
        {custom && (
          <p className={total === rent ? 'muted' : 'error'}>
            Together {money(total, false)}
            {total !== rent &&
              `, that is ${money(Math.abs(rent - total), false)} ${total < rent ? 'too little' : 'too much'}`}
          </p>
        )}
        {message}
        <Button type="submit" disabled={busy || (custom && total !== rent)}>
          Save split
        </Button>
      </form>
    </Modal>
  );
}

export function Occupiers({ t, onClose, reload }) {
  const [list, setList] = useState(t.detail?.main?.occupiers?.length ? t.detail.main.occupiers : ['']),
    { act, busy, message } = useAct(reload);
  return (
    <Modal title="Permitted occupiers" onClose={onClose}>
      <p>People who live there without being a tenant, for example children.</p>
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          act(() => api(`/tenancies/${t.id}`, { method: 'PUT', body: { occupiers: list } })).then(
            good => good && onClose(),
          );
        }}
      >
        {list.map((x, i) => (
          <div key={i} className="actions">
            <input
              className="input"
              aria-label={`Name ${i + 1}`}
              placeholder="Full name"
              value={x}
              onChange={e => setList(list.map((y, j) => (j === i ? e.target.value : y)))}
            />
            <button type="button" className="btn ghost sm" onClick={() => setList(list.filter((_, j) => j !== i))}>
              Remove
            </button>
          </div>
        ))}
        <div>
          <button type="button" className="btn outline sm" onClick={() => setList([...list, ''])}>
            Add another
          </button>
        </div>
        {message}
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      </form>
    </Modal>
  );
}
