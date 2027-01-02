import { CLAIM_STATUS, claimGroup, SCHEDULE_STATUS } from '../../../shared/tenancy';
import { actionsCol, useCrud } from '../../components/crud';
import { Badge, Button, Page, ResourceTable } from '../../components/ui';
import { fmtDate, money } from '../../lib/api';
import { crumb } from './common';

const CLAIM_FILTERS = [
  { name: 'status', label: 'Status', options: CLAIM_STATUS.map(x => [x, x]) },
  { name: 'schedule', label: 'Rent schedule', options: SCHEDULE_STATUS.map(x => [x, x]) },
  { name: 'date', label: 'Claim date', type: 'range' },
];

export function Claims() {
  const crud = useCrud();
  return (
    <Page
      crumb={crumb('View claims')}
      title="View claims"
      actions={
        <div style={{ display: 'flex', gap: 10 }}>
          <a className="btn outline" style={{ textDecoration: 'none' }} href="/api/export/claims.csv">
            Download CSV
          </a>
          <Button onClick={() => crud.add('claims')}>Add claim</Button>
        </div>
      }
    >
      {crud.ui}
      <ResourceTable
        resource="claims"
        version={crud.version}
        filters={CLAIM_FILTERS}
        columns={[
          { key: 'a', title: 'Property address', render: r => r.address },
          { key: 'd', title: 'Claim date', render: r => fmtDate(r.date) },
          {
            key: 's',
            title: 'Status',
            render: r => <Badge tone={{ done: 'grey', progress: 'blue' }[claimGroup(r)] || 'amber'}>{r.status}</Badge>,
          },
          { key: 'r', title: 'Rent schedule', render: r => r.rentSchedule },
          { key: 'o', title: 'Rent owed', render: r => (r.amount == null ? '-' : money(r.amount, false)) },
          { key: 'pd', title: 'Payments to date', render: r => money(r.paid || 0, false) },
          { key: 'l', title: 'Most recent payment', render: r => fmtDate(r.paidDate) },
          actionsCol(crud, 'claims'),
        ]}
      />
    </Page>
  );
}
