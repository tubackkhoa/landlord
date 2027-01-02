import { Navigate, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { FaBolt, FaClock, FaFilter, FaHome, FaMinusCircle, FaUser, FaUserCheck } from 'react-icons/fa';
import { ContactCard, hasContact } from '../components/SiteInfo';
import { Button, Card, Loading, Modal, Page } from '../components/ui';
import { fullAddr, titleCase, useApi } from '../lib/api';
import { line } from './common';

const ACTION = {
  signTenancyAgreement: 'Sign Rental Contract',
  signTermsOfBusiness: 'Sign Terms of Business',
  amlCheck: 'Complete AML check',
  answerOffer: 'Answer the offer for your property',
  approveReport: 'Approve the reference report',
};
const PAGE = { answerOffer: 'offer', approveReport: 'report' };

export const LandlordRedirect = () => <Navigate to="/landlord-hub/home" replace />;

export function LandlordHubHome() {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState({ company: [], hmo: [] });
  const [open, setOpen] = useState(false);
  const { data, error, reload } = useApi('/landlord/home', {
    q,
    company: filter.company.join(','),
    hmo: filter.hmo.join(','),
  });
  const nav = useNavigate();
  if (!data) return <Loading error={error} reload={reload} />;
  return (
    <Page>
      <h1 className="ll-title">Welcome back to your landlord hub</h1>
      <div className={'ll-grid' + (hasContact() ? '' : ' one')}>
        <div>
          <Card
            title={
              <>
                <FaBolt /> Action centre
              </>
            }
          >
            <p>
              Offers to answer, and contracts and Terms of Business to sign, appear here. For anything else, please
              check your email.
            </p>
            {data.actions.length === 0 && <div className="ll-box muted">You're all caught up — no actions due.</div>}
            {data.actions.map(a => (
              <div key={a.type + (a.termsId ?? a.tenancyId)} className="ll-box ll-action">
                <div>
                  <b>{ACTION[a.type] || titleCase(a.type)}</b>
                  <div className="muted">{fullAddr(a.property.address)}</div>
                </div>
                <span className="ll-due">
                  <FaClock color="#f0932b" /> Due now
                </span>
                <Button
                  onClick={() =>
                    nav(
                      a.termsId
                        ? `/landlord-hub/terms/${a.termsId}`
                        : `/landlord-hub/${PAGE[a.type] || 'sign'}/${a.tenancyId}`,
                    )
                  }
                >
                  {PAGE[a.type] ? 'Review' : 'Review and sign'}
                </Button>
              </div>
            ))}
          </Card>
          <div className="ll-portfolio-head">
            <h2>
              <FaHome /> Your property portfolio
            </h2>
            <input
              className="input"
              placeholder="Search by address or postcode"
              value={q}
              onChange={e => setQ(e.target.value)}
            />
            <Button variant="outline" onClick={() => setOpen(true)}>
              <FaFilter /> Filter
            </Button>
          </div>
          {data.summary.map(s => {
            const c = data.companies.find(c => c.id === s.companyId);
            const props = data.properties.filter(p => p.company.id === s.companyId);
            return (
              <Card key={s.companyId}>
                <div className="ll-company">
                  {c.logoUrl && <img src={c.logoUrl} alt="" />}
                  <div>
                    <div style={{ fontSize: 18 }}>{c.name}</div>
                    <div className="muted">
                      {s.propertyCount} {s.propertyCount === 1 ? 'Property' : 'Properties'}
                    </div>
                  </div>
                  <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
                    Identity check
                    <div>
                      <FaMinusCircle color="#666" />{' '}
                      {s.landlordIdentityCheck ? titleCase(s.landlordIdentityCheck.status) : 'Not requested'}
                    </div>
                  </div>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Property address</th>
                        <th>Status</th>
                        <th>Monthly rent</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {props.map(p => (
                        <tr key={p.id}>
                          <td>
                            {line(p.address)}
                            <div className="muted">
                              {p.address.line3}, {p.address.postcode}
                            </div>
                          </td>
                          <td>
                            {p.occupancyStatus === 'occupied' ? (
                              <>
                                <FaUserCheck color="#2a9d8f" /> Occupied
                              </>
                            ) : (
                              <>
                                <FaUser color="#999" /> Vacant
                              </>
                            )}
                          </td>
                          <td>£{(p.monthlyRent.amount / 100).toFixed(2)}</td>
                          <td style={{ textAlign: 'right' }}>
                            <Button
                              variant="outline"
                              onClick={() => nav(`/landlord-hub/landlord/${p.landlordId}/property/${p.id}/overview`)}
                            >
                              View details
                            </Button>
                          </td>
                        </tr>
                      ))}
                      {!props.length && (
                        <tr>
                          <td colSpan={4} className="muted">
                            {s.propertyCount
                              ? 'No properties match your search.'
                              : 'You have no properties with this agency yet.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            );
          })}
        </div>
        {hasContact() && (
          <div>
            <ContactCard />
          </div>
        )}
      </div>
      {open && (
        <FilterModal
          companies={data.companies}
          value={filter}
          onClose={() => setOpen(false)}
          onApply={v => {
            setFilter(v);
            setOpen(false);
          }}
        />
      )}
    </Page>
  );
}

function FilterModal({ companies, value, onApply, onClose }) {
  const [v, setV] = useState(value);
  const toggle = (k, x) => setV({ ...v, [k]: v[k].includes(x) ? v[k].filter(y => y !== x) : [...v[k], x] });
  return (
    <Modal title="Filter" onClose={onClose}>
      <div className="form">
        <b>Agency</b>
        {companies.map(c => (
          <label key={c.id} className="check">
            <input type="checkbox" checked={v.company.includes(c.id)} onChange={() => toggle('company', c.id)} />{' '}
            {c.name}
          </label>
        ))}
        <b>Type</b>
        {[
          ['hmo', 'HMO'],
          ['nonHmo', 'Non-HMO'],
        ].map(([k, l]) => (
          <label key={k} className="check">
            <input type="checkbox" checked={v.hmo.includes(k)} onChange={() => toggle('hmo', k)} /> {l}
          </label>
        ))}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Button variant="outline" onClick={() => onApply({ company: [], hmo: [] })}>
            Reset
          </Button>
          <Button onClick={() => onApply(v)}>Apply</Button>
        </div>
      </div>
    </Modal>
  );
}
