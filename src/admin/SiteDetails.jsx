// Contact and legal details shown on the agency's site (components/SiteInfo.jsx). Super admins only.
import { useState } from 'react';
import { Card, Form } from '../components/ui';
import { api, site, useApi } from '../lib/api';

const f = (name, label, type) => ({ name, label, type });
const FIELDS = [
  f('legalName', 'Registered company name'),
  f('companyNumber', 'Company number'),
  f('vatNumber', 'VAT number'),
  f(
    'regulation',
    'Regulatory statement (for example your redress scheme, client money protection or FCA status)',
    'textarea',
  ),
  f('privacyUrl', 'Privacy policy link', 'url'),
  f('email', 'Contact email', 'email'),
  f('phone', 'Contact phone', 'tel'),
  f('helpUrl', 'Help page link', 'url'),
  f('feedbackUrl', 'Feedback form link', 'url'),
];

export function SiteDetails({ onSaved }) {
  const { data: c, loading } = useApi('/kv/company'),
    [saved, setSaved] = useState(false);
  if (loading)
    return (
      <Card>
        <p>Loading…</p>
      </Card>
    );
  const d = site.agency.details,
    first = !d;
  return (
    <Card title="Site details" className="site-details">
      <p className="muted">
        Landlords and tenants see these on {site.agency.name}'s site, and the legal details also appear on the public
        sign-in page. Anything you leave empty isn't shown.
      </p>
      {first && !saved && (
        <p>Nothing is shown yet. We've filled in what we could from Manage branch: check it, then save.</p>
      )}
      <Form
        submitLabel="Save"
        fields={FIELDS}
        initial={d || { legalName: c?.registeredName || c?.name, email: c?.email, phone: c?.phone }}
        onSubmit={async v => {
          setSaved(false);
          Object.assign(site.agency, await api('/admin/site-details', { method: 'PUT', body: v }));
          setSaved(true);
          onSaved();
        }}
      />
      <p role="status">{saved && 'Saved. Visitors see it when they next load a page.'}</p>
    </Card>
  );
}
