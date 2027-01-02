import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Page } from '../components/ui';
import { money, useApi } from '../lib/api';
import { loading, useTenant } from './common';
import { FinalSteps } from './ContractSigned';

export function Broadband() {
  const { data: offers } = useApi('/tenant/broadband');
  const { data: me, error } = useTenant();
  const [all, setAll] = useState(false);
  if (!offers || !me) return loading(error);
  if (!offers.length)
    return (
      <Page title="Broadband deals">
        <Card>
          <p>There are no broadband deals at the moment.</p>
          <Link to={`/tenant/${me.tenant.id}/tenancy-home/overview`}>Go to my homepage</Link>
        </Card>
      </Page>
    );
  const days = Math.ceil((new Date(me.summary?.startDate) - Date.now()) / 864e5);
  const byPrice = [...offers].sort((a, b) => a.monthlyCost.amount - b.monthlyCost.amount);
  const shown = all ? byPrice : [byPrice[0], [...offers].sort((a, b) => b.speed - a.speed)[0]].filter(Boolean);
  return (
    <Page>
      <Card>
        <FinalSteps active="Broadband" />
      </Card>
      <h1>Broadband deals</h1>
      <p>
        {days > 0 && `Your move-in date is in ${days} days. `}Most providers need 2-3 weeks to set up - book now so
        you're connected from day one.
      </p>
      <div className="grid c2">
        {shown.map((o, i) => (
          <Card key={o.id} title={!all ? (i === 0 ? 'Best price' : 'Best speed') : o.provider}>
            <h3>{o.name}</h3>
            <p>
              <b style={{ fontSize: 26 }}>{money(o.monthlyCost)}</b> per month · <b>{o.speed}Mb</b> avg. speed ·{' '}
              <b>{o.contractPeriod} month</b> contract
            </p>
            <p className="muted">{o.description}</p>
            <ul className="checks">
              {(o.extraData?.keyPoints || []).map(k => (
                <li key={k}>{k}</li>
              ))}
            </ul>
            <a href={o.link} target="_blank" rel="noreferrer">
              <Button>See deal</Button>
            </a>
          </Card>
        ))}
      </div>
      <p style={{ display: 'flex', gap: 10 }}>
        {!all && (
          <Button variant="outline" onClick={() => setAll(true)}>
            See all broadband deals
          </Button>
        )}
        <Link to={`/tenant/${me.tenant.id}/tenancy-home/overview`}>
          <Button variant="ghost">I'll set this up later</Button>
        </Link>
      </p>
    </Page>
  );
}
