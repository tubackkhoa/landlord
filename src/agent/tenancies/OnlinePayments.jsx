import { useSearchParams } from 'react-router-dom';
import { useEffect } from 'react';
import { Badge, Button, Card } from '../../components/ui';
import { useAct } from '../../components/useAct';
import { api, fmtDate, money } from '../../lib/api';

// What the agent has to do next, when the tenancy waits for the agent
const PAY_STATUS = {
  open: ['Not paid yet', 'grey'],
  processing: ['On its way', 'amber'],
  paid: ['Paid', 'green'],
  expired: ['Not completed', 'grey'],
};

export function OnlinePayments({ t, reload }) {
  const { act, busy, message } = useAct(reload),
    [sp, setSp] = useSearchParams(),
    back = sp.get('payment') === 'back',
    list = t.onlinePayments,
    test = t.stripe === 'test' && t.moveInPayment.total > 0 && !t.moveInPayment.receivedAt,
    path = `/tenancies/${t.id}`;
  useEffect(() => {
    if (back)
      api(path + '/payments/check', { method: 'POST' })
        .catch(() => {})
        .finally(() => {
          setSp({}, { replace: true });
          reload();
        });
  }, [back, path, reload, setSp]);
  if (!list.length && !test) return null;
  return (
    <Card
      title="Online payments"
      extra={
        list.some(x => ['open', 'processing'].includes(x.status)) && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => act(() => api(path + '/payments/check', { method: 'POST' }))}
          >
            Check again
          </Button>
        )
      }
    >
      {test && (
        <div className="alert" style={{ marginTop: 0 }}>
          <div>
            <b>Stripe is in test mode</b>
            <div>
              Try the move-in payment of {money(t.moveInPayment.total, false)} with a pretend card. No money moves,
              tenants don't see it, and the tenancy is not marked as paid.
            </div>
          </div>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const { url } = await api(path + '/test-payment', { method: 'POST' });
                window.location.assign(url);
              })
            }
          >
            Try a test payment
          </Button>
        </div>
      )}
      {message}
      {list.map(x => {
        const [l, tone] = PAY_STATUS[x.status] || [x.status, 'grey'];
        return (
          <div key={x.session} className="reminder">
            <span>
              <b>{money(x.amount)}</b> {x.mode === 'test' && <Badge tone="amber">TEST</Badge>}{' '}
              <Badge tone={tone}>{l}</Badge>
              <div className="sub">
                {x.started_by}, {fmtDate(x.paid_at || x.created_at)}
              </div>
              {x.problem && <div className="error">{x.problem}. Look at it in Stripe.</div>}
            </span>
          </div>
        );
      })}
    </Card>
  );
}
