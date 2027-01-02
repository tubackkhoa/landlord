import { useNavigate } from 'react-router-dom';
import { actionsCol, useCrud } from '../../components/crud';
import { Badge, Button, Page, ResourceTable } from '../../components/ui';
import { addr, base, fmtDate, POLICY_STATUS } from '../../lib/api';
import { crumb } from './common';

export function Policies() {
  const nav = useNavigate();
  const crud = useCrud();
  return (
    <Page
      crumb={crumb('View policies')}
      title="View policies"
      actions={
        <div style={{ display: 'flex', gap: 10 }}>
          <Button variant="outline" onClick={() => nav(`${base}/rent-protection`)}>
            Configure pricing
          </Button>
          <Button onClick={() => nav(`${base}/transfer-rpi`)}>Add rent protection</Button>
        </div>
      }
    >
      {crud.ui}
      <ResourceTable
        resource="policies"
        version={crud.version}
        params={{ sort: '-coverStartDate' }}
        onRowClick={r => r.propertyId && nav(`${base}/agent_manage_property/${r.propertyId}/overview`)}
        columns={[
          { key: 'a', title: 'Property address', render: r => addr(r.propertyAddress || r.address) },
          {
            key: 'p',
            title: 'Policy',
            render: r => (
              <>
                <div>{r.productDescription}</div>
                <div className="sub">{r.uniqueReferenceNumber}</div>
              </>
            ),
          },
          { key: 's', title: 'Start date', render: r => fmtDate(r.coverStartDate) },
          { key: 'e', title: 'End date', render: r => fmtDate(r.coverEndDate) },
          {
            key: 'st',
            title: 'Status',
            render: r => {
              const [l, t] = POLICY_STATUS[r.policyStatus] || [r.policyStatus];
              return <Badge tone={t}>{l}</Badge>;
            },
          },
          {
            key: 'r',
            title: 'Renewal status',
            render: r =>
              r.renewalStatus === 'opted_out'
                ? 'Opted out'
                : r.renewalStatus === 'auto_renewing'
                  ? 'Auto renewing'
                  : r.renewalStatus || '-',
          },
          { key: 'pv', title: 'Provider', render: r => r.provider },
          actionsCol(crud, 'policies'),
        ]}
      />
    </Page>
  );
}
