import { actionsCol, useCrud } from '../../components/crud';
import { Badge, Button, Page, ResourceTable } from '../../components/ui';
import { fmtDate, money } from '../../lib/api';
import { crumb } from './common';

export function LandlordRequests() {
  const crud = useCrud();
  return (
    <Page
      crumb={crumb('Landlord requests')}
      title="Landlord requests"
      actions={<Button onClick={() => crud.add('landlord_requests')}>Add request</Button>}
    >
      {crud.ui}
      <ResourceTable
        resource="landlord_requests"
        version={crud.version}
        columns={[
          { key: 'l', title: 'Landlord', render: r => r.landlord },
          { key: 'a', title: 'Address', render: r => r.address },
          { key: 'r', title: 'Requested', render: r => fmtDate(r.requested) },
          { key: 't', title: 'Tenancy start', render: r => fmtDate(r.tenancyStart) },
          { key: 'c', title: 'You charge', render: r => (r.charge ? money(+r.charge, false) : '-') },
          {
            key: 's',
            title: 'Status',
            render: r => <Badge tone={{ Approved: 'green', Declined: 'red' }[r.status] || 'amber'}>{r.status}</Badge>,
          },
          actionsCol(crud, 'landlord_requests'),
        ]}
      />
    </Page>
  );
}
