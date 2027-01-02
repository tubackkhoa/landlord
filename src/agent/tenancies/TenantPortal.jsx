import { Link } from 'react-router-dom';
import { Button } from '../../components/ui';
import { api, base, fmtDate } from '../../lib/api';
import { refState } from '../tenant/Referencing';

const STEP_NAMES = {
  yourDetails: 'contact details',
  tenancyDocuments: 'agreement read',
  tenancyGuide: 'guide signed',
  metadata: 'about them',
  marketingPreferences: 'marketing',
};

// What this tenant did in their own portal
export function TenantPortal({ t, tn, act }) {
  const p = t.portal?.[tn.id];
  if (!p) return null;
  const done = p.steps.filter(k => p.application[k]),
    g = p.guarantor,
    a = p.application.metadata,
    path = `/tenancies/${t.id}/tenants/${tn.id}`;
  const answer = accept => act(() => api(`${path}/guarantor`, { method: 'POST', body: { accept } }));
  return (
    <>
      {(done.length > 0 || tn.stage <= 2) && (
        <div className="sub">
          Application: {done.length} of {p.steps.length} steps
          {done.length > 0 && done.length < p.steps.length && ` (${done.map(k => STEP_NAMES[k]).join(', ')})`}
        </div>
      )}
      {a && (
        <div className="sub">
          {[
            a.isStudent && 'Student',
            a.firstTimeRenting && 'First time renting',
            [true, 'yes'].includes(a.utilitiesHelp) && 'Would like help with utilities',
            a.occupants &&
              `${a.occupants} ${a.occupants === 1 ? 'person' : 'people'} in ${a.households} ${a.households === 1 ? 'household' : 'households'}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      )}
      {a?.occupants >= 3 && a.households > 1 && !t.propertyFull?.detail?.isHmo && (
        <div className="error">
          Three or more people from more than one household: this home may be an HMO. Check whether it{' '}
          <a
            href="https://www.gov.uk/find-licences/house-in-multiple-occupation-licence"
            target="_blank"
            rel="noreferrer"
          >
            needs a licence
          </a>
          .
        </div>
      )}
      {tn.stage > 2 && t.tenancy.stage < 6 && (p.references || p.next === 'references') && (
        <div className="sub">
          References: {refState(p.references)}{' '}
          <Link to={`${base}/tenancy/${t.id}/tenant/${tn.id}/referencing`}>
            {p.references?.submittedAt && !p.references.passedAt && !p.references.rejectedAt ? 'Review' : 'View'}
          </Link>
        </div>
      )}
      {tn.guarantor?.name && (
        <div className="sub">
          Guarantor: {[tn.guarantor.name, tn.guarantor.email, tn.guarantor.phone].filter(Boolean).join(' · ')}
        </div>
      )}
      {!tn.guarantor?.name && !g && tn.needsGuarantor && <div className="sub">Needs a guarantor</div>}
      {g && (
        <div className="alert">
          <div>
            <b>Suggested guarantor</b>
            <div>{[g.title, g.firstName, g.lastName].filter(Boolean).join(' ')}</div>
            <div className="sub">{[g.email, g.phone].filter(Boolean).join(' · ')}</div>
          </div>
          <span style={{ display: 'flex', gap: 8 }}>
            <Button onClick={() => answer(true)}>Accept</Button>
            <Button
              variant="outline"
              onClick={() =>
                confirm('Refuse this guarantor? The tenant can then suggest someone else.') && answer(false)
              }
            >
              Refuse
            </Button>
          </span>
        </div>
      )}
      {p.deleteRequestedAt && (
        <div className="error">Asked for their account to be deleted on {fmtDate(p.deleteRequestedAt)}</div>
      )}
    </>
  );
}
