import { Link, useNavigate, useParams } from 'react-router-dom';
import { useState } from 'react';
import { useCrud } from '../../components/crud';
import { TENANCY_DOCS } from '../../components/crud/fields';
import { TestServices } from '../../components/TestServices';
import { Badge, Button, Card, DataTable, Loading, Modal, NotFound, Page, Tabs } from '../../components/ui';
import {
  addr,
  api,
  base,
  fmtDate,
  money,
  SERVICE_LEVEL,
  STAGES,
  TENANCY_TYPES,
  titleCase,
  useApi,
} from '../../lib/api';
import { TenantForm } from '../tenant/TenantForm';
import { ActivityLog } from './ActivityLog';
import { AgreementCard, GuideCard, TermsCards } from './AgreementCards';
import { ContactTenants } from './ContactTenants';
import { CancelCard, OfferCard, ReportCard } from './OfferCards';
import { OnlinePayments } from './OnlinePayments';
import { Occupiers, RentShares, StaffRow } from './PeopleCards';
import { EmailState, NextStep, OfferStep, Progress } from './Progress';
import { RentReview } from './RentReview';
import { addedBy } from './Tenancies';
import { TenantPortal } from './TenantPortal';

const TTABS = [
  ['overview', 'Overview'],
  ['details', 'Details'],
  ['documents', 'Documents'],
  ['rent-reviews', 'Rent Reviews'],
  ['activity', 'Activity log'],
];

export function TenancyDetail() {
  const { id, tab = 'overview' } = useParams();
  const nav = useNavigate();
  const { data: t, error, reload } = useApi(`/tenancies/${id}/full`),
    [err, setErr] = useState(''),
    [contact, setContact] = useState(false),
    [panel, setPanel] = useState('');
  const agents = useApi('/agents', { limit: 1000 }).data?.results;
  const crud = useCrud((mode, r) => (mode === 'del' && r.tenancy ? nav(`${base}/tenancies/all`) : reload()));
  if (error) return <NotFound />;
  if (!t) return <Loading />;
  const act = async fn => {
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr(e.message);
    }
    reload();
  };
  const x = t.tenancy,
    d = t.detail || {},
    m = d.main || {},
    dep = d.deposit || {};
  const tenants = d.tenants || [];
  return (
    <Page
      crumb={
        <>
          <Link to={`${base}/agent_manage_property/${t.property.id}/overview`}>{addr(t.property.address)}</Link> /
          Manage tenancy
        </>
      }
      title="Tenancy"
      actions={
        <div style={{ display: 'flex', gap: 10 }}>
          <Button variant="outline" onClick={() => crud.edit('tenancies', t)}>
            Edit tenancy
          </Button>
          <Button variant="ghost" onClick={() => crud.del('tenancies', t)}>
            Delete
          </Button>
        </div>
      }
    >
      {contact && (
        <ContactTenants t={t} crud={crud} version={crud.version} onClose={() => setContact(false)} onSent={reload} />
      )}
      {crud.ui}
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      <Tabs items={TTABS.map(([k, l]) => ({ to: `${base}/tenancy/${id}/${k}`, label: l }))} />

      {tab === 'overview' && (
        <>
          <Progress
            p={d.progress}
            onExecute={async () => {
              await api(`/tenancies/${id}`, { method: 'PUT', body: { stage: 6 } });
              reload();
            }}
          />
          <OnlinePayments t={t} reload={reload} />
          <NextStep
            t={t}
            act={act}
            onContact={() => setContact(true)}
            onAgreement={() => crud.add('tenancy_documents', { tenancyId: t.id, type: 'agreement' })}
            onSigning={() => act(() => api(`/tenancies/${id}`, { method: 'PUT', body: { stage: 5 } }))}
          />
          <OfferStep t={t} reload={reload} />
          <div className="grid side">
            <Card title="Summary">
              <div className="kv">
                <div className="label">Address</div>
                {addr(t.property.address)}
              </div>
              <StaffRow
                t={t}
                what="createdBy"
                label="Created by"
                name={addedBy(t, agents) + (m.addedBy?.at ? `, ${fmtDate(m.addedBy.at)}` : '')}
                reload={reload}
              />
              <StaffRow
                t={t}
                what="administrator"
                label="Assigned administrator"
                name={m.administrator?.name || addedBy(t, agents)}
                reload={reload}
              />
              <div className="kv">
                <div className="label">Start date</div>
                {fmtDate(x.startDate)}
              </div>
              <div className="kv">
                <div className="label">Tenancy type</div>
                {TENANCY_TYPES[x.type]}
              </div>
              <div className="kv">
                <div className="label">Contract type</div>
                {SERVICE_LEVEL[x.serviceLevel] || x.serviceLevel}
              </div>
              <div className="kv">
                <div className="label">Deposit</div>
                {dep.type
                  ? `${titleCase(dep.type.toLowerCase())} deposit of ${money(dep.amount, false)}${dep.provider ? `, held with ${dep.provider}` : ''}`
                  : '-'}
              </div>
              <div className="kv">
                <div className="label">Rent Protection Insurance</div>
                {t.covered ? 'Covered' : 'Not covered'}
              </div>
              <h3>Rent Details</h3>
              <div className="kv">
                <div className="label">Monthly rent</div>
                {money(m.monthlyRentalAmount)}
              </div>
              <div className="kv">
                <div className="label">Rent due</div>
                {titleCase([m.rentDetails?.dayOfMonth, m.rentDetails?.paymentFrequency].filter(Boolean).join(' ')) ||
                  '-'}
              </div>
              <div className="kv">
                <div className="label">Landlords</div>
                {t.landlords.map((l, i) => (
                  <div key={l.id}>
                    <Link to={`${base}/landlords/${l.id}`}>{l.name}</Link>
                    {[5, 7].includes(x.stage) && (
                      <span className="muted">
                        {' '}
                        ·{' '}
                        {x.landlords?.[i]?.signed
                          ? `Signed${x.landlords[i].signedAt ? ` ${fmtDate(x.landlords[i].signedAt)}` : ''}`
                          : 'Not signed yet'}
                      </span>
                    )}
                    <EmailState log={d.emails} landlord={l} />
                  </div>
                ))}
              </div>
            </Card>
            <Card title="Tenants">
              {tenants.length ? (
                tenants.map(tn => (
                  <div className="person" key={tn.id}>
                    <div className="circle">{tn.contactDetails?.forename?.[0]}</div>
                    <div style={{ flex: 1 }}>
                      <b>{tn.contactDetails?.fullname}</b>{' '}
                      {tn.referencing?.product && (
                        <Badge tone="blue">{titleCase(tn.referencing.product.toLowerCase())}</Badge>
                      )}
                      <div className="muted">
                        {tn.allSigned ? `Signed${tn.signedAt ? ` ${fmtDate(tn.signedAt)}` : ''}` : STAGES[tn.stage]} ·{' '}
                        {tn.email} · {tn.contactDetails?.phone}
                      </div>
                      <div className="sub">
                        Rent {money(tn.rent, false)} · Deposit {money(tn.securityDeposit, false)}{' '}
                        {tn.referencing?.sections &&
                          '· ' +
                            Object.entries(tn.referencing.sections)
                              .filter(([, v]) => v)
                              .map(([k, v]) => `${k}: ${v}`)
                              .join(', ')}
                      </div>
                      <EmailState log={d.emails} tenant={tn} />
                      <TenantPortal t={t} tn={tn} act={act} />
                    </div>
                    <Link to={`${base}/tenancy/${t.id}/tenant/${tn.id}/payments`}>View</Link>
                  </div>
                ))
              ) : (
                <p className="muted">{x.tenants.length} tenant(s)</p>
              )}
              {tenants.length > 1 && (
                <p className="sub">
                  Rent split:{' '}
                  {tenants.map(y => `${y.contactDetails?.forename} ${money(t.rentShares[y.id], false)}`).join(' · ')}
                </p>
              )}
              {m.occupiers?.length > 0 && <p className="sub">Also living there: {m.occupiers.join(', ')}</p>}
              <p className="actions">
                {x.stage !== 6 && (
                  <Button variant="outline" onClick={() => setPanel('tenant')}>
                    Add tenant
                  </Button>
                )}
                {tenants.length > 1 && (
                  <Button variant="ghost" onClick={() => setPanel('shares')}>
                    Adjust rent shares
                  </Button>
                )}
                <Button variant="ghost" onClick={() => setPanel('occupiers')}>
                  Permitted occupiers
                </Button>
              </p>
              {panel === 'shares' && <RentShares t={t} onClose={() => setPanel('')} reload={reload} />}
              {panel === 'occupiers' && <Occupiers t={t} onClose={() => setPanel('')} reload={reload} />}
              {panel === 'tenant' && (
                <Modal wide title="Add new tenant" onClose={() => setPanel('')}>
                  <TenantForm
                    t={t}
                    onDone={() => {
                      setPanel('');
                      reload();
                    }}
                  />
                </Modal>
              )}
              {tenants.length > 0 && x.stage !== 6 && (
                <Button variant="outline" onClick={() => setContact(true)}>
                  {d.emails?.some(e => e.status === 'sent') ? 'Contact tenants again' : 'Contact tenants'}
                </Button>
              )}
              {t.moves.length > 0 && (
                <>
                  <h3>Utility moves</h3>
                  <DataTable
                    rows={t.moves}
                    onRowClick={() => nav(`${base}/agent_manage_property/${t.property.id}/utilities`)}
                    columns={[
                      { key: 't', title: 'Move', render: mv => mv.type },
                      { key: 'd', title: 'Date', render: mv => fmtDate(mv.moveDate) },
                      { key: 'u', title: 'Utilities', render: mv => mv.utilityMoves.map(u => u.type).join(', ') },
                    ]}
                  />
                </>
              )}
            </Card>
          </div>
          <div className="grid c2 below">
            <OfferCard t={t} reload={reload} />
            <AgreementCard
              t={t}
              reload={reload}
              onUpload={() => crud.add('tenancy_documents', { tenancyId: t.id, type: 'agreement' })}
            />
            <ReportCard t={t} reload={reload} />
            <GuideCard t={t} reload={reload} />
            <CancelCard t={t} />
          </div>
          <TestServices id={t.id} />
        </>
      )}

      {tab === 'activity' && <ActivityLog t={t} />}
      {tab === 'details' && <TermsCards t={t} onEdit={() => crud.edit('tenancies', t)} />}

      {tab === 'documents' && (
        <>
          <Card
            title="Documents"
            extra={
              <Button variant="outline" onClick={() => crud.add('tenancy_documents', { tenancyId: t.id })}>
                Upload from device
              </Button>
            }
          >
            <p className="muted">The tenants can open these. The landlord can open the tenancy agreement.</p>
            <DataTable
              rows={(d.files || []).map(y => ({ ...y, id: y.fileId, tenancyId: t.id }))}
              empty="No documents yet"
              columns={[
                {
                  key: 'n',
                  title: 'File',
                  render: y => (
                    <a href={y.fileUrl} target="_blank" rel="noreferrer">
                      {y.fileName}
                    </a>
                  ),
                },
                { key: 't', title: 'Type', render: y => Object.fromEntries(TENANCY_DOCS)[y.type] },
                { key: 'a', title: 'Added', render: y => `${fmtDate(y.addedAt)}, ${y.addedBy}` },
                {
                  key: 'x',
                  title: '',
                  render: y => (
                    <button className="btn ghost sm" onClick={() => crud.del('tenancy_documents', y)}>
                      Delete
                    </button>
                  ),
                },
              ]}
            />
          </Card>
        </>
      )}

      {tab === 'rent-reviews' && <RentReview t={t} act={act} reload={reload} />}
    </Page>
  );
}
