import { Link, useNavigate, useParams } from 'react-router-dom';
import { FaCheckCircle, FaChevronRight, FaClock, FaWifi } from 'react-icons/fa';
import { PLATFORM_NAME } from '../../shared/platform';
import { Button, Card, DataTable, Page, Tabs } from '../components/ui';
import { fmtDate, fullAddr, useApi } from '../lib/api';
import { gbp, loading, stepIndex, STEPS, useTenant } from './common';
import { MissingInfo } from './Home';

export function TenancyHome() {
  const { tab = 'overview' } = useParams();
  const { data: me, reload, error } = useTenant();
  const nav = useNavigate();
  const { data: bb } = useApi('/tenant/broadband');
  if (!me) return loading(error);
  const t = me.tenant.id,
    cur = stepIndex(me),
    docs = me.documents,
    pay = me.moveInMonies?.shouldPay;
  return (
    <Page>
      <h1>
        Hi {me.tenant.contactDetails.forename}, welcome to {PLATFORM_NAME}! 👋
      </h1>
      <Card>
        <div className="tenant-steps">
          {STEPS.map((s, i) => (
            <div key={s} className="tenant-step">
              <div>
                <b style={{ fontWeight: i === cur ? 700 : 400 }}>{s}</b>
                {i === cur && (
                  <div className="muted">
                    <FaClock /> In progress
                  </div>
                )}
                {i < cur && (
                  <div className="muted">
                    <FaCheckCircle color="#5cb85c" /> Completed
                  </div>
                )}
              </div>
              {i < STEPS.length - 1 && <FaChevronRight />}
            </div>
          ))}
        </div>
        {me.next && (
          <div className="alert">
            <div>
              <b>Next: {me.next.title}</b>
              <div className="muted">{me.next.text}</div>
            </div>
            <Button onClick={() => nav(me.next.to)}>Continue</Button>
          </div>
        )}
        {!me.next && cur === 0 && (
          <div className="alert">
            <div>
              <b>Complete your tenancy application</b>
            </div>
            <Button onClick={() => nav(`/tenant-application-preview/${t}`)}>Continue</Button>
          </div>
        )}
        {!me.next && cur === 1 && (
          <p className="muted">
            {me.state.references?.passedAt
              ? 'Your references are accepted. Next, your agent prepares the tenancy agreement for you to sign.'
              : 'Your agent is checking your references. Next, you sign the tenancy agreement here.'}
          </p>
        )}
        {me.waitingForAgreement && (
          <p className="muted">Your agent is preparing the tenancy agreement. You can sign it here soon.</p>
        )}
        {cur === 2 && me.tenant.allSigned && (
          <p className="muted">You have signed. We are waiting for the others to sign.</p>
        )}
        {cur === 4 && <p className="muted">Everyone has signed. Your agent completes the tenancy.</p>}
        {pay && me.next?.key !== 'pay' && (
          <div className="alert">
            <div>
              <b>Pay your move in monies</b>
            </div>
            <Button onClick={() => nav(`/tenant_contract_signed/${t}`)}>See how to pay</Button>
          </div>
        )}
      </Card>
      <Tabs
        items={[
          { to: `/tenant/${t}/tenancy-home/overview`, label: 'Overview' },
          { to: `/tenant/${t}/tenancy-home/documents`, label: 'Documents' },
        ]}
      />
      {tab === 'overview' ? (
        <div className="grid side">
          <Card title="Summary">
            <div className="kv">
              <div className="label">Address</div>
              {fullAddr(me.tenancy?.address)}
            </div>
            <div className="kv">
              <div className="label">Rent</div>
              {gbp(me.tenant.rent)}
            </div>
            <div className="kv">
              <div className="label">Start date</div>
              {fmtDate(me.summary?.startDate)}
            </div>
            {me.summary?.endDate && (
              <div className="kv">
                <div className="label">End date</div>
                {fmtDate(me.summary.endDate)}
              </div>
            )}
            {me.tenancy?.coTenants.length > 0 && (
              <div className="kv">
                <div className="label">Living with</div>
                {me.tenancy.coTenants.join(', ')}
              </div>
            )}
            {me.tenant.holdingDeposit > 0 && (
              <div className="kv">
                <div className="label">Holding deposit</div>
                {gbp(me.tenant.holdingDeposit)}
              </div>
            )}
            <div className="kv">
              <div className="label">Security deposit</div>
              {gbp(me.tenant.securityDeposit)}
            </div>
            {cur > 0 && (
              <div className="kv">
                <div className="label">Your application</div>
                <Link to={`/tenant-application-preview/${t}`}>View or edit</Link>
              </div>
            )}
            <div className="kv">
              <div className="label">Agent</div>
              {me.agent?.companyName}
              <div className="muted">{me.agent?.contactDetails?.fullname}</div>
            </div>
            {(me.tenant.needsGuarantor || me.state.guarantor) && (
              <div className="kv">
                <div className="label">Guarantor</div>
                {me.tenant.guarantorName || (
                  <Link to={`/provide-guarantor/${t}`}>
                    {me.state.guarantor ? 'View guarantor request' : 'Provide a guarantor'}
                  </Link>
                )}
              </div>
            )}
          </Card>
          <div>
            {bb?.length > 0 && (
              <Card
                title={
                  <>
                    <FaWifi /> Broadband deals
                  </>
                }
                extra={<Link to={`/broadband/${t}`}>See deals</Link>}
              >
                <h2>Get your new place online before you move in</h2>
                <p>Compare speeds and prices from leading providers, and have it set up ready for day one.</p>
                <p className="muted">
                  {bb.length} deals available from {[...new Set(bb.map(o => o.provider))].join(', ')}
                </p>
              </Card>
            )}
          </div>
        </div>
      ) : (
        <Card title="Documents">
          <DataTable
            rows={docs}
            empty="No documents yet"
            columns={[
              {
                key: 'n',
                title: 'Document',
                render: r => (
                  <a href={r.url} target="_blank" rel="noreferrer">
                    {r.name}
                  </a>
                ),
              },
              { key: 't', title: 'Type', render: r => r.kind },
            ]}
          />
        </Card>
      )}
      <MissingInfo me={me} reload={reload} />
    </Page>
  );
}
