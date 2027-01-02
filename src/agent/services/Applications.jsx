import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { actionsCol, useCrud } from '../../components/crud';
import { Button, Page, ResourceTable } from '../../components/ui';
import { useAct } from '../../components/useAct';
import { addr, api, base, fmtDate } from '../../lib/api';
import { applicationStatus, useApplicationForms } from './ApplicationForms';

const APPLICATION_FILTERS = [
  {
    name: 'status',
    label: 'Show',
    options: [
      ['active', 'Active'],
      ['archived', 'Archived'],
    ],
  },
  { name: 'completed', label: 'Form filled in', type: 'yesno' },
];

export function Applications() {
  const nav = useNavigate();
  const crud = useCrud((mode, r) => mode === 'add' && r.token && forms.send(r));
  const forms = useApplicationForms(crud),
    [moved, setMoved] = useState(0),
    { act, busy, message } = useAct(() => setMoved(n => n + 1));
  const archive = r =>
    act(() =>
      api(`/applications/${r.id}`, {
        method: 'PUT',
        body: { status: r.status === 'archived' ? 'active' : 'archived' },
      }),
    );
  return (
    <Page title="Applications" actions={<Button onClick={() => crud.add('applications')}>Add application</Button>}>
      {crud.ui}
      {forms.ui}
      {message}
      <ResourceTable
        resource="applications"
        filters={APPLICATION_FILTERS}
        version={crud.version + moved}
        onRowClick={r => nav(`${base}/agent_manage_property/${r.propertyId}/applications`)}
        columns={[
          {
            key: 'a',
            title: 'Applicant',
            render: r => (
              <>
                <div>{r.applicantName}</div>
                <div className="sub">{r.applicantEmail}</div>
              </>
            ),
          },
          { key: 'p', title: 'Property address', render: r => addr(r.propertyAddress) },
          { key: 'd', title: 'Date sent', render: r => fmtDate(r.dateFormSent) },
          { key: 's', title: 'Status', render: applicationStatus },
          forms.col,
          {
            key: 'ar',
            title: '',
            render: r => (
              <button
                className="btn ghost sm"
                disabled={busy}
                onClick={e => {
                  e.stopPropagation();
                  archive(r);
                }}
              >
                {r.status === 'archived' ? 'Restore' : 'Archive'}
              </button>
            ),
          },
          actionsCol(crud, 'applications'),
        ]}
      />
    </Page>
  );
}
