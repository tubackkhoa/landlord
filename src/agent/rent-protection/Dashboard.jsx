import { Link } from 'react-router-dom';
import { FaChevronRight, FaCreditCard } from 'react-icons/fa';
import { RowActions, useCrud } from '../../components/crud';
import { Badge, Button, Card, DataTable, Loading, Page } from '../../components/ui';
import { base, money, POLICY_STATUS, useApi } from '../../lib/api';
import { crumb } from './common';

export function RentProtectionDashboard() {
  const { data: s, error, reload: again } = useApi('/rent-protection/summary');
  const { data: products, reload } = useApi('/rent-protection/products');
  const crud = useCrud(reload);
  if (!s) return <Loading error={error} reload={again} />;
  const pct = s.coverage,
    unpriced = (products || []).filter(p => !p.price).length;
  return (
    <Page crumb={crumb()} title="Rent protection dashboard">
      {crud.ui}
      {unpriced > 0 && (
        <>
          <h2 style={{ margin: '10px 0 14px' }}>Needs action</h2>
          <Card>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <FaCreditCard color="#f0a43a" size={22} />
              <span style={{ flex: 1 }}>
                <b>Finish your pricing</b> {unpriced} {unpriced === 1 ? 'product has' : 'products have'} no landlord
                price yet
              </span>
              <button
                className="link"
                onClick={() => document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' })}
              >
                <FaChevronRight /> Set prices
              </button>
            </div>
          </Card>
        </>
      )}
      <h2 style={{ margin: '10px 0 14px' }}>Your policies</h2>
      <div className="grid c2">
        <Card title="Your coverage" extra={<Link to={`${base}/rent-protection/policies`}>View policies</Link>}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 24, padding: '20px 0' }}>
            <div className="donut" style={{ background: `conic-gradient(var(--teal) ${pct * 3.6}deg, #e8e8ea 0)` }}>
              <div style={{ fontSize: 22, flexDirection: 'column' }}>
                {pct.toFixed(2)}%
                <small className="muted" style={{ fontSize: 12 }}>
                  Protected
                </small>
              </div>
            </div>
            <p style={{ fontSize: 18 }}>
              of your properties have <Link to={`${base}/rent-protection/policies`}>active policies</Link>
            </p>
          </div>
        </Card>
        <Card title="Policy statuses">
          {!Object.keys(s.statuses).length && <p className="muted">No policies yet.</p>}
          {Object.entries(s?.statuses || {}).map(([k, v]) => (
            <div className="reminder" key={k}>
              <b>{v}</b>
              <span>
                <Badge tone={POLICY_STATUS[k]?.[1]}>{POLICY_STATUS[k]?.[0] || k}</Badge>
              </span>
            </div>
          ))}
        </Card>
      </div>
      <h2 style={{ margin: '24px 0 14px' }}>Your claims</h2>
      <Card title="Your open claims" extra={<Link to={`${base}/rent-protection/claims`}>View all claims</Link>}>
        <div className="grid c2">
          {[
            ['schedule', 'Rent schedule needed', 'Send it to keep the claim moving'],
            ['review', 'Under review', 'New claims pending validation'],
            ['mediation', 'In mediation', 'Working with the tenant to recover rent'],
            ['progress', 'In progress', 'Accepted and moving forward with legal action (where applicable)'],
          ].map(([k, t, d]) => (
            <div key={k} className="reminder">
              <b>{s.openClaims[k]}</b>
              <span>
                <b>{t}</b>
                <div className="muted">{d}</div>
              </span>
            </div>
          ))}
        </div>
      </Card>
      <div id="products" />
      <Card title="Products" extra={<Button onClick={() => crud.add('products')}>Add product</Button>}>
        <p className="muted">The rent protection you offer. These are the choices under “Add rent protection”.</p>
        <DataTable
          rows={products}
          loading={!products}
          empty="No products yet"
          columns={[
            { key: 'c', title: 'Product', render: p => p.productCode },
            { key: 'pr', title: 'Provider', render: p => p.provider },
            { key: 'r', title: 'Rent range', render: p => `${money(p.rentRange.from)} – ${money(p.rentRange.to)}` },
            { key: 'f', title: 'Provider fee', render: p => money(p.goodlordFee) },
            { key: 'm', title: 'Term', render: p => `${p.months} months · ${p.paymentPlan}` },
            {
              key: 'lp',
              title: 'Landlord price',
              render: p => (p.price ? money(p.price) : <Badge tone="amber">Not set</Badge>),
            },
            { key: 'x', title: '', render: p => <RowActions crud={crud} r="products" row={p} /> },
          ]}
        />
      </Card>
    </Page>
  );
}
