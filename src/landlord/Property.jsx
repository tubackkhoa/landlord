import { Link, useParams } from 'react-router-dom';
import { useState } from 'react';
import {
  FaCalendarAlt,
  FaChevronDown,
  FaChevronUp,
  FaFilePdf,
  FaHome,
  FaPen,
  FaShieldAlt,
  FaTrash,
  FaUmbrella,
  FaUpload,
} from 'react-icons/fa';
import { Badge, Card, NotFound, Page, Tabs } from '../components/ui';
import { useSave } from '../components/useSave';
import { api, fmtDate, money, SERVICE_LEVEL, titleCase, useApi, UTILITY_STATUS } from '../lib/api';
import { DOCS, line, LinkButton, MGMT, TSTATUS, TTYPE } from './common';
import { InsuranceModal, MoveOut, UploadModal } from './PropertyDialogs';

export function LandlordProperty() {
  const { lid, pid, tab = 'overview' } = useParams();
  const { data, error, reload } = useApi(`/landlord/property/${pid}`);
  if (error) return <NotFound />;
  if (!data) return null;
  const p = data.property,
    b = `/landlord-hub/landlord/${lid}/property/${pid}`;
  return (
    <Page
      crumb={
        <>
          <Link to="/landlord-hub/home">Home</Link> / {line(p.address)}
        </>
      }
    >
      <h1 className="ll-title" style={{ marginBottom: 4 }}>
        {line(p.address)}
      </h1>
      <div style={{ fontSize: 18, marginBottom: 16 }}>
        {p.address.line3}, {p.address.postcode}
      </div>
      <Tabs
        items={[
          ['overview', 'Overview'],
          ['tenancies', 'Tenancies'],
          ['termsOfBusiness', 'Terms of Business'],
          ['utilities', 'Utilities'],
        ].map(([k, label]) => ({ to: `${b}/${k}`, label }))}
      />
      {tab === 'overview' && <PropertyOverview d={data} reload={reload} b={b} />}
      {tab === 'tenancies' && <PropertyTenancies d={data} b={b} />}
      {tab === 'termsOfBusiness' && (
        <Card>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {['Service level', 'Status', 'Date created', 'Management fee', 'Fee frequency'].map(h => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.termsOfBusiness.length ? (
                  data.termsOfBusiness.map((t, i) => (
                    <tr key={i}>
                      <td>{MGMT[t.serviceLevel] || SERVICE_LEVEL[t.serviceLevel] || t.serviceLevel}</td>
                      <td>
                        {t.id && t.text ? (
                          <Link to={`/landlord-hub/terms/${t.id}`}>
                            {t.status === 'signed' ? 'Signed' : 'Read and sign'}
                          </Link>
                        ) : (
                          titleCase(t.status)
                        )}
                      </td>
                      <td>{fmtDate(t.createdAt)}</td>
                      <td>{t.managementFee}</td>
                      <td>{t.feeFrequency}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="muted" style={{ textAlign: 'center' }}>
                      No results found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="muted" style={{ textAlign: 'right' }}>
            {data.termsOfBusiness.length ? `1 - ${data.termsOfBusiness.length}` : '0 - 0'} of{' '}
            {data.termsOfBusiness.length}
          </div>
        </Card>
      )}
      {tab === 'utilities' && data.moves.canMoveOut?.length > 0 && (
        <MoveOut pid={p.id} tenancies={data.moves.canMoveOut} reload={reload} />
      )}
      {tab === 'utilities' && (
        <Card>
          {data.moves.propertyMoves.length ? (
            data.moves.propertyMoves.map(m => (
              <div key={m.id} className="ll-box">
                <div className="ll-row">
                  <b>
                    {titleCase(m.type)} · {fmtDate(m.date)}
                  </b>
                  <Badge tone={m.status === 'inProgress' ? 'amber' : 'green'}>{titleCase(m.status)}</Badge>
                </div>
                {m.utilities.map((u, i) => {
                  const [label, tone] = UTILITY_STATUS[u.status] || [titleCase(u.status), 'grey'];
                  return (
                    <div key={i} className="ll-row" style={{ marginTop: 8 }}>
                      <span>
                        {titleCase(u.type)}
                        {u.supplier && <span className="muted"> · {u.supplier}</span>}
                      </span>
                      <Badge tone={tone}>{label}</Badge>
                    </div>
                  );
                })}
              </div>
            ))
          ) : (
            <p>
              Once all parties have signed a new tenancy agreement, a corresponding move in will automatically appear
              here.
            </p>
          )}
        </Card>
      )}
    </Page>
  );
}

function PropertyOverview({ d, reload, b }) {
  const [ins, setIns] = useState(false);
  const [upload, setUpload] = useState(null);
  const { save, error } = useSave();
  const moving = d.moves.propertyMoves.filter(m => m.status === 'inProgress').length;
  const p = d.property,
    llbc = d.llbc[0],
    rp = d.rentProtection.coverage[0];
  const insured = llbc?.insuranceInPlace;
  return (
    <div className="ll-overview">
      <Card
        title={
          <>
            <FaHome /> Property details
          </>
        }
      >
        <h4>Status</h4>
        <Badge tone={p.occupancyStatus === 'occupied' ? 'green' : 'grey'}>{titleCase(p.occupancyStatus)}</Badge>
        <h4>Property management</h4>
        <div className="ll-box ll-mgmt">
          {MGMT[p.managementLevel] || titleCase(p.managementLevel)}
          {p.company.logoUrl && <img src={p.company.logoUrl} alt={p.company.name} />}
        </div>
        <h4>Utility Management</h4>
        <div className="ll-row">
          <span>{moving ? `${moving} ${moving === 1 ? 'move' : 'moves'} in progress` : 'No moves in progress'}</span>
          <Link to={`${b}/utilities`}>View details</Link>
        </div>
      </Card>
      <Card
        title={
          <>
            <FaShieldAlt /> Protection Centre
          </>
        }
      >
        <div className="ll-protect">
          <div className="ll-box">
            <div className="ll-row">
              <b>
                <FaUmbrella /> Building &amp; Contents Insurance
              </b>
              {llbc && <Badge tone={insured ? 'green' : 'amber'}>{insured ? 'Insured' : 'Not insured'}</Badge>}
            </div>
            <p>
              {d.insurance[0]?.expiryDate
                ? `Expires ${fmtDate(d.insurance[0].expiryDate)}`
                : 'Expiry date not provided'}
            </p>
            <LinkButton onClick={() => setIns(true)}>
              <FaPen /> {llbc ? 'Edit details' : 'Add details'}
            </LinkButton>
            {llbc && (
              <>
                {' '}
                <LinkButton
                  onClick={() =>
                    confirm('Remove your insurance details?') &&
                    save(async () => {
                      await api(`/landlord/property/${p.id}/insurance`, { method: 'DELETE' });
                      reload();
                    })
                  }
                >
                  <FaTrash /> Remove
                </LinkButton>
              </>
            )}
          </div>
          <div className="ll-box">
            <div className="ll-row">
              <b>
                <FaHome /> Rent Protection Cover
              </b>
              <Badge tone={rp.status === 'noPolicies' ? 'amber' : 'green'}>
                {rp.status === 'noPolicies' ? 'Not covered' : 'Covered'}
              </Badge>
            </div>
            <p>
              {rp.status === 'noPolicies'
                ? 'This property is not covered. Please contact your agent about Rent Protection Cover.'
                : `Policy expires ${fmtDate(rp.mostRecentPolicy?.endDate)}`}
            </p>
          </div>
        </div>
        {error}
        <div className="ll-docs">
          {d.safety.map(s => {
            const [label, Icon] = DOCS[s.type] || [titleCase(s.type), FaFilePdf];
            return (
              <div key={s.type} className="ll-box">
                <div className="ll-row">
                  <b>
                    <Icon /> {label}
                  </b>
                  {s.status !== 'uploaded' && (
                    <Badge tone={s.status === 'expired' ? 'red' : 'grey'}>{titleCase(s.status)}</Badge>
                  )}
                </div>
                <p>
                  {s.hasDocument
                    ? s.expiresAt
                      ? `${s.status === 'expired' ? 'Expired' : 'Expires'} ${fmtDate(s.expiresAt)}`
                      : 'Uploaded'
                    : 'No certificate on file'}
                </p>
                {s.hasDocument && (
                  <div className="muted" style={{ marginBottom: 8 }}>
                    {s.canEdit ? `Added by you: ${s.fileName}` : 'Supplied by your agent'}
                    {s.fileUrl && (
                      <>
                        {' '}
                        ·{' '}
                        <a href={s.fileUrl} target="_blank" rel="noreferrer">
                          Open
                        </a>
                      </>
                    )}
                  </div>
                )}
                {(s.canEdit || s.canUpload) && (
                  <LinkButton onClick={() => setUpload(s.type)}>
                    <FaUpload /> {s.canEdit ? 'Replace' : 'Upload'}
                  </LinkButton>
                )}
                {s.canEdit && (
                  <>
                    {' '}
                    <LinkButton
                      onClick={() =>
                        confirm('Remove this certificate?') &&
                        save(async () => {
                          await api(`/landlord/property/${p.id}/safety/${s.type}`, { method: 'DELETE' });
                          reload();
                        })
                      }
                    >
                      <FaTrash /> Remove
                    </LinkButton>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </Card>
      {ins && (
        <InsuranceModal
          initial={llbc}
          onClose={() => setIns(false)}
          onSave={async v => {
            await api(`/landlord/property/${p.id}/insurance`, { method: 'PUT', body: v });
            setIns(false);
            reload();
          }}
        />
      )}
      {upload && (
        <UploadModal
          type={upload}
          onClose={() => setUpload(null)}
          onSave={async v => {
            await api(`/landlord/property/${p.id}/safety/${upload}`, { method: 'POST', body: v });
            setUpload(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function PropertyTenancies({ d, b }) {
  const [open, setOpen] = useState({});
  const list = [...d.tenancies].sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)));
  return (
    <>
      {!list.length && (
        <Card>
          <p className="muted">No tenancies for this property yet.</p>
        </Card>
      )}
      {list.map(t => {
        const [label, tone] = TSTATUS[t.status] || [titleCase(t.status), 'grey'];
        return (
          <Card key={t.id}>
            <div className="ll-row">
              <Badge tone={tone}>{label}</Badge>
              <span>
                <FaCalendarAlt />{' '}
                {t.status === 'openApplication'
                  ? `Proposed start: ${fmtDate(t.startDate)}`
                  : !t.endDate
                    ? `${t.status === 'upcoming' ? 'Starts' : 'Started'}: ${fmtDate(t.startDate)}`
                    : `${fmtDate(t.startDate)} - ${fmtDate(t.endDate)}`}
              </span>
            </div>
            <hr />
            <div style={{ fontSize: 18 }}>{money(t.monthlyRent)} /month</div>
            <div className="muted">
              {t.isAssuredTenancyTransition
                ? 'Assured Tenancy (Transitioned from AST)'
                : TTYPE[t.type] || titleCase(t.type)}{' '}
              | {MGMT[t.managementLevel] || titleCase(t.managementLevel)}
            </div>
            <hr />
            <a
              href="#"
              className="ll-more"
              onClick={e => {
                e.preventDefault();
                setOpen({ ...open, [t.id]: !open[t.id] });
              }}
            >
              {open[t.id] ? <FaChevronUp /> : <FaChevronDown />} Show {open[t.id] ? 'less' : 'more'} details
            </a>{' '}
            <Link style={{ float: 'right' }} to={`${b}/tenancy/${t.id}`}>
              View tenancy details
            </Link>
            {open[t.id] && (
              <div className="ll-details">
                <div>
                  <h4>Tenants</h4>
                  {t.tenants.map(x => (
                    <div key={x.id}>
                      {x.name}
                      {x.guarantor && <span className="muted"> (guarantor: {x.guarantor.name})</span>}
                    </div>
                  ))}
                </div>
                <div>
                  <h4>Deposit</h4>
                  {t.deposit ? (
                    <>
                      {money(t.deposit.amount)} · {titleCase(t.deposit.type.toLowerCase())}
                      <div className="muted">
                        {[t.deposit.provider, t.deposit.holder && `held by ${t.deposit.holder}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </>
                  ) : (
                    'None'
                  )}
                </div>
                <div>
                  <h4>Documents</h4>
                  {t.documents.map(doc => (
                    <div key={doc.fileId}>
                      <FaFilePdf />{' '}
                      {doc.url ? (
                        <a href={doc.url} target="_blank" rel="noreferrer">
                          {titleCase(doc.type)}
                        </a>
                      ) : (
                        titleCase(doc.type)
                      )}{' '}
                      <span className="muted">
                        — {titleCase(doc.status)} {doc.completedDate && fmtDate(doc.completedDate)}
                      </span>
                    </div>
                  ))}
                  {t.landlordSignedAt && (
                    <div>
                      <FaFilePdf /> Tenancy Agreement{' '}
                      <span className="muted">— signed by you {fmtDate(t.landlordSignedAt)}</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </Card>
        );
      })}
      <div className="muted" style={{ textAlign: 'right' }}>
        {list.length ? 1 : 0} - {list.length} of {list.length}
      </div>
    </>
  );
}
