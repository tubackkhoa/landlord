import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { actionsCol, useCrud } from '../../components/crud';
import { Badge, Button, Card, DataTable, Page, ResourceTable } from '../../components/ui';
import { addr, base, CERT_TYPES, certStatus, fmtDate, isoDay, useApi } from '../../lib/api';

export function Certificates() {
  const nav = useNavigate();
  const { data: s, reload } = useApi('/certificates-stats');
  const crud = useCrud(reload);
  const [show, setShow] = useState(null); // status filter set by the cards
  const { data: all, reload: reloadAll } = useApi(show && '/certificates', { limit: 5000 });
  useEffect(() => {
    if (crud.version && show) reloadAll();
  }, [crud.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const cols = [
    { key: 'p', title: 'Property', render: r => addr(r.address) },
    { key: 'c', title: 'Certificate', render: r => CERT_TYPES[r.certificateType] || r.certificateType },
    { key: 'e', title: 'Expiry date', render: r => (r.certificateExpiresAt ? fmtDate(r.certificateExpiresAt) : 'N/A') },
    {
      key: 's',
      title: 'Expiry status',
      render: r => {
        const [l, t] = certStatus(r.certificateExpiresAt);
        return <Badge tone={t}>{l}</Badge>;
      },
    },
    actionsCol(crud, 'certificates'),
  ];
  const card = (k, n, label, color) => (
    <div className={'stat-card' + (show === k ? ' on' : '')} onClick={() => setShow(show === k ? null : k)}>
      <span>
        <b style={{ color }}>{n ?? 0}</b>
        {label}
      </span>
      <a>{show === k ? 'Show all' : 'View'}</a>
    </div>
  );
  const isIn = r => {
    const d = (r.certificateExpiresAt || '').slice(0, 10);
    return show === 'missing' ? !d : d && (show === 'expired' ? d < isoDay() : d >= isoDay() && d < isoDay(30));
  };
  const openDocs = r => nav(`${base}/agent_manage_property/${r.propertyId}/documents`);
  return (
    <Page
      title="Property certificates"
      actions={<Button onClick={() => crud.add('documents')}>Upload certificate</Button>}
    >
      {crud.ui}
      <div className="stat-cards">
        {card('expired', s?.expired, 'Expired certificates', '#c33')}
        {card('expiring', s?.expiring, 'Expiring in < 30 days', '#e8a33d')}
        {card('missing', s?.missing, 'Missing certificates')}
      </div>
      <h2 style={{ margin: '10px 0 14px' }}>Certificates</h2>
      {show ? (
        <Card>
          <DataTable
            rows={all?.results.filter(isIn)}
            loading={!all}
            onRowClick={openDocs}
            columns={cols}
            empty="No certificates"
          />
        </Card>
      ) : (
        <ResourceTable resource="certificates" version={crud.version} onRowClick={openDocs} columns={cols} />
      )}
    </Page>
  );
}
