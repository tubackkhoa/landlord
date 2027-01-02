import { useNavigate, useSearchParams } from 'react-router-dom';
import { Card, DataTable, Page } from '../components/ui';
import { addr, base, useApi } from '../lib/api';

// Global search: queries each resource through the same generic endpoint
export function Search() {
  const [sp] = useSearchParams();
  const q = sp.get('q') || '';
  const nav = useNavigate();
  const L = useApi('/landlords', { q, limit: 10 }),
    P = useApi('/properties', { q, limit: 10 }),
    T = useApi('/tenancies', { q, limit: 10 }),
    R = useApi('/referencing', { q, limit: 10 });
  return (
    <Page title={`Search: "${q}"`}>
      <Card title={`Landlords (${L.data?.total ?? 0})`}>
        <DataTable
          rows={L.data?.results}
          onRowClick={r => nav(`${base}/landlords/${r.id}`)}
          columns={[
            { key: 'n', title: 'Name', render: r => r.name },
            { key: 'e', title: 'Email', render: r => r.email },
          ]}
        />
      </Card>
      <Card title={`Properties (${P.data?.total ?? 0})`}>
        <DataTable
          rows={P.data?.results}
          onRowClick={r => nav(`${base}/agent_manage_property/${r.id}/overview`)}
          columns={[{ key: 'a', title: 'Address', render: r => addr(r.address || r.detail) }]}
        />
      </Card>
      <Card title={`Referencing (${R.data?.total ?? 0})`}>
        <DataTable
          rows={R.data?.results}
          columns={[
            { key: 'a', title: 'Applicants', render: r => r.applicants.map(a => a.fullName).join(', ') },
            { key: 'p', title: 'Property', render: r => addr(r.address) },
          ]}
        />
      </Card>
      <Card title={`Tenancies (${T.data?.total ?? 0})`}>
        <DataTable
          rows={T.data?.results}
          onRowClick={r => nav(`${base}/tenancy/${r.id}/overview`)}
          columns={[{ key: 'a', title: 'Property', render: r => addr(r.property.address) }]}
        />
      </Card>
    </Page>
  );
}
