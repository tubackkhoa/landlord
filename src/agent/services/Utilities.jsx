import { useNavigate } from 'react-router-dom';
import { actionsCol, useCrud } from '../../components/crud';
import { Badge, Button, Page, ResourceTable } from '../../components/ui';
import { addr, base, fmtDate } from '../../lib/api';

const MOVE_FILTERS = [
  {
    name: 'type',
    label: 'Move type',
    options: [
      ['move-in', 'Move in'],
      ['move-out', 'Move out'],
    ],
  },
  { name: 'date', label: 'Date of move', type: 'range' },
];

export function Utilities() {
  const nav = useNavigate();
  const crud = useCrud();
  return (
    <Page title="Utility management dashboard" actions={<Button onClick={() => crud.add('moves')}>Add a move</Button>}>
      {crud.ui}
      <h2 style={{ marginBottom: 14 }}>All moves</h2>
      <ResourceTable
        resource="moves"
        filters={MOVE_FILTERS}
        version={crud.version}
        params={{ sort: '-moveDate' }}
        onRowClick={r => nav(`${base}/agent_manage_property/${r.propertyId}/utilities`)}
        columns={[
          { key: 'p', title: 'Property', render: r => addr(r.propertyAddress) },
          { key: 't', title: 'Move type', render: r => (r.type === 'move-in' ? 'Move in' : 'Move out') },
          { key: 'd', title: 'Date of move', render: r => fmtDate(r.moveDate) },
          {
            key: 's',
            title: 'Utility status',
            render: r => (
              <span>
                {r.utilityMoves.map(u => (
                  <Badge key={u.id} tone={u.status === 'succeeded' ? 'green' : u.status === 'failed' ? 'red' : 'grey'}>
                    {u.type}
                  </Badge>
                ))}
              </span>
            ),
          },
          {
            key: 'a',
            title: 'Action required',
            render: r =>
              r.meterReadingRequirements?.electricity?.required &&
              !r.meterReadingRequirements.electricity.provided &&
              r.meterReadingRange?.allowed ? (
                <Badge tone="amber">Add meter readings</Badge>
              ) : (
                'No action required'
              ),
          },
          actionsCol(crud, 'moves'),
        ]}
      />
    </Page>
  );
}
