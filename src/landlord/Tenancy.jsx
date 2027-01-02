import { Link, useParams } from 'react-router-dom';
import { FaFilePdf } from 'react-icons/fa';
import { Badge, Card, NotFound, Page } from '../components/ui';
import { fmtDate, money, titleCase, useApi } from '../lib/api';
import { line, MGMT, TSTATUS, TTYPE } from './common';

const DOC_STATUS = {
  toSign: 'To sign',
  completed: 'Signed by everyone',
  sent: 'Sent',
  accepted: 'Accepted',
  refused: 'Refused',
  approved: 'Approved',
};
const docStatus = d =>
  `${DOC_STATUS[d.status] || titleCase(d.status)}${d.completedDate ? ` on ${fmtDate(d.completedDate)}` : ''}`;

export function LandlordTenancy() {
  const { lid, pid, id } = useParams(),
    { data, error } = useApi(`/landlord/property/${pid}`);
  if (error) return <NotFound />;
  if (!data) return null;
  const t = data.tenancies.find(x => x.id === +id),
    p = data.property,
    b = `/landlord-hub/landlord/${lid}/property/${pid}`;
  if (!t) return <NotFound />;
  const people = t.tenants.flatMap(x => [
      { key: x.id, name: x.name, role: 'Tenant' },
      ...(x.guarantor ? [{ key: `g${x.id}`, name: x.guarantor.name, role: `Guarantor of ${x.name}` }] : []),
    ]),
    [label, tone] = TSTATUS[t.status] || [titleCase(t.status), 'grey'];
  const docs = [
    ...t.documents,
    ...(t.landlordSignedAt ? [{ type: 'yourSignature', status: 'signed', completedDate: t.landlordSignedAt }] : []),
  ];
  return (
    <Page
      crumb={
        <>
          <Link to="/landlord-hub/home">Home</Link> / <Link to={`${b}/overview`}>{line(p.address)}</Link> /{' '}
          <Link to={`${b}/tenancies`}>Tenancies</Link> / Tenancy details
        </>
      }
    >
      <h1 className="ll-title" style={{ marginBottom: 4 }}>
        {line(p.address)}
      </h1>
      <p>
        <Badge tone={tone}>{label}</Badge> {t.status === 'openApplication' ? 'Proposed start' : 'Start'}:{' '}
        {fmtDate(t.startDate)}
        {t.endDate && ` · End: ${fmtDate(t.endDate)}`}
        {t.bedroom && ` · Room ${t.bedroom}`}
      </p>
      <Card title="Documents">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {docs.map((d, i) => (
                <tr key={i}>
                  <td>
                    <FaFilePdf /> {titleCase(d.type)}
                  </td>
                  <td>{docStatus(d)}</td>
                  <td style={{ textAlign: 'right' }}>
                    {d.url && (
                      <a href={d.url} target="_blank" rel="noreferrer">
                        View
                      </a>
                    )}
                  </td>
                </tr>
              ))}
              {!docs.length && (
                <tr>
                  <td colSpan={3} className="muted">
                    No documents yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="grid c2">
        <Card title="Tenants">
          {people.map(x => (
            <div key={x.key} className="kv">
              <b>{x.name}</b>
              <div className="muted">{x.role}</div>
            </div>
          ))}
          {!people.length && <p className="muted">No tenants yet.</p>}
        </Card>
        <Card title="Rent and deposit">
          <div className="kv">
            <div className="label">Rent</div>
            {money(t.monthlyRent)} /month
          </div>
          <div className="kv">
            <div className="label">Deposit</div>
            {t.deposit ? (
              <>
                {money(t.deposit.amount)}
                <div className="muted">
                  {[
                    titleCase(t.deposit.type.toLowerCase()),
                    t.deposit.provider,
                    t.deposit.holder && `held by ${t.deposit.holder}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </>
            ) : (
              'None'
            )}
          </div>
          <div className="kv">
            <div className="label">Tenancy</div>
            {TTYPE[t.type] || titleCase(t.type)} | {MGMT[t.managementLevel] || titleCase(t.managementLevel)}
          </div>
        </Card>
      </div>
    </Page>
  );
}
