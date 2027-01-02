import { useState } from 'react';
import { RowActions } from '../../components/crud';
import { Badge, Button, Card, DataTable } from '../../components/ui';
import { base, fmtDate, UTILITY_STATUS } from '../../lib/api';

export function MovesPanel({ moves, nav, crud, propertyId }) {
  const add = () => crud.add('moves', { propertyId });
  const [sel, setSel] = useState(0);
  const m = moves[sel] || moves[0];
  if (!moves.length)
    return (
      <Card>
        <p className="muted">No utility moves for this property.</p>
        <Button onClick={add}>⊕ Add a move out</Button>
      </Card>
    );
  return (
    <div className="grid side">
      <Card>
        <Button style={{ width: '100%' }} onClick={add}>
          ⊕ Add a move out
        </Button>
        <h3>All moves ({moves.length})</h3>
        <div className="list-pick">
          {moves.map((x, i) => (
            <button key={x.id} className={x === m ? 'active' : ''} onClick={() => setSel(i)}>
              {x.type === 'move-in' ? 'Move in' : 'Move out'} {fmtDate(x.moveDate)}
            </button>
          ))}
        </div>
      </Card>
      <Card
        title={m.type === 'move-in' ? '➜ Move in' : '⇠ Move out'}
        extra={<RowActions crud={crud} r="moves" row={m} />}
      >
        <p>
          <b>{m.type === 'move-in' ? 'Tenancy start' : 'Move out date'}</b> {fmtDate(m.moveDate)}{' '}
          {m.tenancyId && (
            <a
              style={{ float: 'right', cursor: 'pointer' }}
              onClick={() => nav(`${base}/tenancy/${m.tenancyId}/overview`)}
            >
              View tenancy details
            </a>
          )}
        </p>
        <div className="alert" style={{ borderColor: '#2f5bd3' }}>
          ℹ Don't forget to inform tenants that they may be eligible for Council Tax discounts or exemptions. To find
          out, they should contact their council provider directly.
        </div>
        <DataTable
          rows={m.utilityMoves}
          columns={[
            { key: 'type', title: 'Utility', render: u => u.type[0].toUpperCase() + u.type.slice(1) },
            {
              key: 's',
              title: 'Status',
              render: u => {
                const [l, t] = UTILITY_STATUS[u.status] || [u.status];
                return <Badge tone={t}>{l}</Badge>;
              },
            },
            { key: 'd', title: 'Date sent', render: u => fmtDate(u.moveSentAt) },
            { key: 'sup', title: 'Supplier', render: u => u.supplier?.name || '—' },
          ]}
        />
        <h3>Contacts</h3>
        {m.contacts.map(c => (
          <div key={c.id}>
            {c.firstName} {c.lastName} <span className="muted">({c.type})</span>
          </div>
        ))}
        {m.suppliersToldBy && (
          <p>
            <b>Council and suppliers</b>{' '}
            {m.suppliersToldBy === 'landlord'
              ? 'The landlord tells them.'
              : 'The landlord would like you to tell them.'}
          </p>
        )}
        <p className="muted">
          Created by {m.createdBy} on {fmtDate(m.createdAt)}
        </p>
      </Card>
    </div>
  );
}
