// Rent per month: what is due from every running tenancy, and what has been received. Agents record payments by hand.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RowActions, useCrud } from '../components/crud';
import { Badge, Button, Card, DataTable, Loading, Modal, Page } from '../components/ui';
import { addr, base, fmtDate, isoDay, money, useApi } from '../lib/api';

const STATUS = {
  paid: ['Paid', 'green'],
  part: ['Part paid', 'blue'],
  none: ['No payment recorded', 'amber'],
  due: ['Not due yet', 'grey'],
};
const shift = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n)).toISOString().slice(0, 7);
const label = m => new Date(m + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export default function Rent() {
  const nav = useNavigate();
  const [month, setMonth] = useState(isoDay().slice(0, 7)),
    [status, setStatus] = useState(''),
    [open, setOpen] = useState(null);
  const { data, error, reload } = useApi('/rent', { month });
  const crud = useCrud(() => {
    setOpen(null);
    reload();
  });
  if (!data) return <Loading error={error} reload={reload} />;
  const rows = data.rows.filter(r => !status || r.status === status),
    left = r => Math.max(0, Math.round((r.rent - r.paid) * 100) / 100);
  return (
    <Page title="Rent" sub="Record the rent you receive. No money is collected here, and tenants are not contacted.">
      {crud.ui}
      <Card
        title={label(data.month)}
        extra={
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="outline" onClick={() => setMonth(shift(month, -1))}>
              ‹ Previous
            </Button>
            <Button variant="outline" onClick={() => setMonth(shift(month, 1))}>
              Next ›
            </Button>
          </div>
        }
      >
        <p style={{ fontSize: 18 }}>
          <b>{money(data.received, false)}</b> received of <b>{money(data.total, false)}</b>
        </p>
        <div className="stat-tabs">
          {[
            ['', 'All', data.rows.length],
            ...Object.entries(STATUS).map(([k, [l]]) => [k, l, data.rows.filter(r => r.status === k).length]),
          ].map(([k, l, n]) => (
            <button key={k} className={status === k ? 'active' : ''} onClick={() => setStatus(k)}>
              {l}
              <b>{n}</b>
            </button>
          ))}
        </div>
        <DataTable
          rows={rows}
          empty="No tenancies"
          onRowClick={r => nav(`${base}/tenancy/${r.id}/overview`)}
          columns={[
            {
              key: 'a',
              title: 'Property',
              render: r => (
                <>
                  <div>{addr(r.address)}</div>
                  <div className="sub">{r.tenants.join(', ')}</div>
                </>
              ),
            },
            { key: 'd', title: 'Due', render: r => fmtDate(r.due) },
            { key: 'r', title: 'Rent', render: r => money(r.rent, false) },
            {
              key: 'p',
              title: 'Received',
              render: r =>
                r.paid ? (
                  <button
                    className="link"
                    onClick={e => {
                      e.stopPropagation();
                      setOpen(r);
                    }}
                  >
                    {money(r.paid, false)}
                  </button>
                ) : (
                  '-'
                ),
            },
            { key: 's', title: 'Status', render: r => <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge> },
            {
              key: 'x',
              title: '',
              render: r =>
                r.status !== 'paid' && (
                  <button
                    className="btn ghost sm"
                    onClick={e => {
                      e.stopPropagation();
                      crud.add('rent_payments', { tenancyId: r.id, month: data.month, amount: left(r) || '' });
                    }}
                  >
                    Record payment
                  </button>
                ),
            },
          ]}
        />
      </Card>
      {open && !crud.ui && (
        <Modal wide title={`Payments for ${label(data.month)}`} onClose={() => setOpen(null)}>
          <DataTable
            rows={open.payments}
            columns={[
              { key: 'd', title: 'Date', render: x => fmtDate(x.date) },
              { key: 'a', title: 'Amount', render: x => money(x.amount, false) },
              { key: 'n', title: 'Note', render: x => x.note || '-' },
              { key: 'b', title: 'Recorded by', render: x => x.recordedBy },
              { key: '_', title: '', render: x => <RowActions crud={crud} r="rent_payments" row={x} /> },
            ]}
          />
        </Modal>
      )}
    </Page>
  );
}
