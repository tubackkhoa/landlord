// The form for a tenant's landlord or employer (link from an email). No sign-in; see refereeForm in server/references/referees.js.
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { SiteFooter } from '../components/SiteInfo';
import { AuthTop, Card, Form } from '../components/ui';
import { api, useApi } from '../lib/api';

export default function RefereeForm() {
  const { token } = useParams(),
    { data: d, error } = useApi(`/referee/${token}`),
    [done, setDone] = useState(false);
  const field = ([name, label, type, required = true]) => ({
    name,
    label: required ? label : `${label} (optional)`,
    required,
    ...(type === 'yesno'
      ? {
          type: 'select',
          options: [
            ['Yes', 'Yes'],
            ['No', 'No'],
          ],
        }
      : Array.isArray(type)
        ? { type: 'select', options: type.map(x => [x, x]) }
        : { type }),
  });
  return (
    <div className="auth-page">
      <AuthTop />
      <div style={{ padding: 20 }}>
        <Card className="narrow">
          {error ? (
            <>
              <h1>Form not found</h1>
              <p>{error.message}</p>
            </>
          ) : !d ? null : done || d.complete ? (
            <>
              <h1>Thank you</h1>
              <p>{d.agency} has received your answers.</p>
            </>
          ) : (
            <>
              <h1>Reference for {d.tenant}</h1>
              <p>
                {d.kind === 'landlord'
                  ? `They named you as the landlord or agent of ${d.address}.`
                  : 'They named you as their employer.'}{' '}
                {d.agency} uses your answers to decide about their tenancy.
              </p>
              <Form
                initial={{ name: d.name }}
                submitLabel="Send reference"
                fields={[{ name: 'name', label: 'Your name', required: true }, ...d.ask.map(field)]}
                onSubmit={async v => {
                  await api(`/referee/${token}`, { method: 'POST', body: v });
                  setDone(true);
                }}
              />
            </>
          )}
        </Card>
      </div>
      <SiteFooter />
    </div>
  );
}
