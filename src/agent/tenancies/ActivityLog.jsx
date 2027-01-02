import { Card, DataTable } from '../../components/ui';

export function ActivityLog({ t }) {
  const rows = (t.detail?.log || [])
    .map((x, i) => ({
      id: i,
      at: x.createdAt || x.date,
      who: x.user?.name || '-',
      what: (Array.isArray(x.eventMessage) ? x.eventMessage : [x.eventMessage])
        .filter(Boolean)
        .join('. ')
        .replace(/<[^>]+>/g, ''),
    }))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)) || b.id - a.id);
  return (
    <Card title="Activity log">
      <DataTable
        rows={rows}
        empty="Nothing yet"
        columns={[
          {
            key: 'a',
            title: 'When',
            width: 170,
            render: x =>
              x.at ? new Date(x.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '-',
          },
          { key: 'w', title: 'Who', width: 180, render: x => x.who },
          { key: 't', title: 'What', render: x => x.what },
        ]}
      />
    </Card>
  );
}
