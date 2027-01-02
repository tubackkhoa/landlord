import { useNavigate } from 'react-router-dom';
import { FaBuilding } from 'react-icons/fa';
import { COUNTRIES } from '../../../shared/tenancy';
import { actionsCol, useCrud } from '../../components/crud';
import { Badge, Button, Page, ResourceTable } from '../../components/ui';
import { addr, base, SERVICE_LEVEL, site, useApi } from '../../lib/api';

const PROPERTY_FILTERS = [
  {
    name: 'status',
    label: 'Status',
    options: [
      ['occupied', 'Occupied'],
      ['vacant', 'Vacant'],
      ['archived', 'Archived'],
    ],
  },
  {
    name: 'serviceLevel',
    label: 'Service level',
    options: [
      ['MANAGED_AND_RENT_COLLECTION', 'Fully managed'],
      ['RENT_COLLECTION', 'Rent collection'],
      ['LET', 'Let only'],
    ],
  },
  { name: 'country', label: 'Country', options: COUNTRIES.map(x => [x, x]) },
];

export function Properties() {
  const nav = useNavigate();
  const { data: ll } = useApi('/landlords', { limit: 1000 });
  const crud = useCrud((mode, p) => mode === 'add' && nav(`${base}/agent_manage_property/${p.id}/overview`));
  const names = Object.fromEntries((ll?.results || []).map(l => [l.id, l.name]));
  return (
    <Page
      title="Properties"
      sub={
        <>
          <FaBuilding /> {site.agency.name}
        </>
      }
      actions={<Button onClick={() => crud.add('properties')}>Add property</Button>}
    >
      {crud.ui}
      <ResourceTable
        version={crud.version}
        resource="properties"
        filters={PROPERTY_FILTERS}
        params={{ sort: 'address.address1' }}
        onRowClick={r => nav(`${base}/agent_manage_property/${r.id}/overview`)}
        columns={[
          {
            key: 'a',
            title: 'Address',
            render: r => (
              <>
                <div>{addr(r.address)}</div>
                <div className="sub">
                  {(r.landlordIds || [])
                    .map(id => names[id])
                    .filter(Boolean)
                    .join(', ')}
                </div>
              </>
            ),
          },
          { key: 's', title: 'Service level', render: r => SERVICE_LEVEL[r.serviceLevel] || '-' },
          {
            key: 'st',
            title: 'Property status',
            render: r =>
              r.archived ? (
                <Badge>Archived</Badge>
              ) : r.currentTenancies?.length ? (
                <Badge tone="green">Occupied</Badge>
              ) : (
                <Badge>Vacant</Badge>
              ),
          },
          actionsCol(crud, 'properties'),
        ]}
      />
    </Page>
  );
}
