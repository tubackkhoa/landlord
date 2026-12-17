import { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { FaBuilding } from 'react-icons/fa';
import { Page, Card, ResourceTable, Tabs, Field, DataTable, Badge, Button } from '../components/ui';
import { useApi, base, addr, fmtDate, TENANCY_TYPES, STAGES, UTILITY_STATUS, SERVICE_LEVEL, CERT_TYPES, certStatus, POLICY_STATUS } from '../lib/api';

export function Properties() {
  const nav = useNavigate();
  const { data: ll } = useApi('/landlords', { limit: 1000 });
  const names = Object.fromEntries((ll?.results || []).map(l => [l.id, l.name]));
  return (
    <Page title="Properties" sub={<><FaBuilding /> Oliver Suites Ltd</>}>
      <ResourceTable resource="properties" params={{ sort: 'address.address1' }} onRowClick={r => nav(`${base}/agent_manage_property/${r.id}/overview`)} columns={[
        { key: 'a', title: 'Address', render: r => <><div>{addr(r.address)}</div><div className="sub">{(r.landlordIds || []).map(id => names[id]).filter(Boolean).join(', ')}</div></> },
        { key: 's', title: 'Service level', render: r => SERVICE_LEVEL[r.serviceLevel] || '-' },
        { key: 'st', title: 'Property status', render: r => r.archived ? <Badge>Archived</Badge> : r.currentTenancies?.length ? <Badge tone="green">Occupied</Badge> : <Badge>Vacant</Badge> },
        { key: 'v', title: '', render: () => <a>View</a> },
      ]} />
    </Page>
  );
}

export function Certificates() {
  const nav = useNavigate();
  const { data: s } = useApi('/certificates-stats');
  return (
    <Page title="Property certificates">
      <div className="stat-cards">
        <div className="stat-card"><span><b style={{ color: '#c33' }}>{s?.expired ?? 0}</b>Expired certificates</span><a>View</a></div>
        <div className="stat-card"><span><b style={{ color: '#e8a33d' }}>{s?.expiring ?? 0}</b>Expiring in &lt; 30 days</span><a>View</a></div>
        <div className="stat-card"><span><b>{s?.propertiesMissing ?? 0}</b>Properties missing certificates</span><a>View</a></div>
      </div>
      <Card className="hero" >
        <div><h2>Streamline your compliance <Badge tone="blue">NEW</Badge></h2><p>With just a click, secure the certificates you need with Safe2, for seamless property management.</p><Button>Purchase property certificates</Button></div>
        <div className="art" />
      </Card>
      <h2 style={{ margin: '10px 0 14px' }}>Certificates</h2>
      <ResourceTable resource="certificates" onRowClick={r => nav(`${base}/agent_manage_property/${r.propertyId}/documents`)} columns={[
        { key: 'p', title: 'Property', render: r => addr(r.address) },
        { key: 'c', title: 'Certificate', render: r => CERT_TYPES[r.certificateType] || r.certificateType },
        { key: 'e', title: 'Expiry date', render: r => r.certificateExpiresAt ? fmtDate(r.certificateExpiresAt) : 'N/A' },
        { key: 's', title: 'Expiry status', render: r => { const [l, t] = certStatus(r.certificateExpiresAt); return <Badge tone={t}>{l}</Badge>; } },
        { key: 'v', title: '', render: () => <a>View</a> },
      ]} />
    </Page>
  );
}

export function MovesPanel({ moves, nav }) {
  const [sel, setSel] = useState(0);
  const m = moves[sel];
  if (!moves.length) return <Card><p className="muted">No utility moves for this property.</p><Button>⊕ Add a move out</Button></Card>;
  return (
    <div className="grid side">
      <Card>
        <Button style={{ width: '100%' }}>⊕ Add a move out</Button>
        <h3>All moves ({moves.length})</h3>
        <div className="list-pick">
          {moves.map((x, i) => <button key={x.id} className={i === sel ? 'active' : ''} onClick={() => setSel(i)}>{x.type === 'move-in' ? 'Move in' : 'Move out'} {fmtDate(x.moveDate)}</button>)}
        </div>
      </Card>
      <Card title={m.type === 'move-in' ? '➜ Move in' : '⇠ Move out'}>
        <p><b>{m.type === 'move-in' ? 'Tenancy start' : 'Move out date'}</b> {fmtDate(m.moveDate)} {m.tenancyId && <a style={{ float: 'right', cursor: 'pointer' }} onClick={() => nav(`${base}/tenancy/${m.tenancyId}/overview`)}>View tenancy details</a>}</p>
        <div className="alert" style={{ borderColor: '#2f5bd3' }}>ℹ Don't forget to inform tenants that they may be eligible for Council Tax discounts or exemptions. To find out, they should contact their council provider directly.</div>
        <DataTable rows={m.utilityMoves} columns={[
          { key: 'type', title: 'Utility', render: u => u.type[0].toUpperCase() + u.type.slice(1) },
          { key: 's', title: 'Status', render: u => { const [l, t] = UTILITY_STATUS[u.status] || [u.status]; return <Badge tone={t}>{l}</Badge>; } },
          { key: 'd', title: 'Date sent', render: u => fmtDate(u.moveSentAt) },
          { key: 'sup', title: 'Supplier', render: u => u.supplier?.name || '—' },
        ]} />
        <h3>Contacts</h3>
        {m.contacts.map(c => <div key={c.id}>{c.firstName} {c.lastName} <span className="muted">({c.type})</span></div>)}
        <p className="muted">Created by {m.createdBy} on {fmtDate(m.createdAt)}</p>
      </Card>
    </div>
  );
}

const PTABS = ['overview', 'documents', 'applications', 'licence', 'utilities'];

export function PropertyDetail() {
  const { id, tab = 'overview' } = useParams();
  const nav = useNavigate();
  const { data: p } = useApi(`/properties/${id}/full`);
  if (!p) return <Page><p>Loading…</p></Page>;
  const d = p.detail || {};
  const a = p.address || d;
  const activeMove = p.moves.find(m => m.utilityMoves.some(u => ['sent', 'created', 'supplier-identified'].includes(u.status)));
  return (
    <Page crumb={`${a.address1}, ${a.postcode}`}>
      <Card className="detail-head">
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <div>
            <h1>{[a.address1, a.address2].filter(Boolean).join(', ')}</h1>
            <div>{a.city}, {a.postcode}</div>
          </div>
          <div><Button variant="ghost">✎ Edit property</Button></div>
        </div>
        <div style={{ marginTop: 14 }}><Badge>PRS: {d.propertyRegistrationStatus === 'window_not_open' ? 'Window not open' : d.propertyRegistrationStatus || 'Unknown'}</Badge> {p.archived && <Badge>Archived</Badge>}</div>
      </Card>
      <Tabs items={PTABS.map(k => ({ to: `${base}/agent_manage_property/${id}/${k}`, label: k[0].toUpperCase() + k.slice(1) }))} />

      {tab === 'overview' && <>
        <div className="grid c2">
          <Card title="Summary">
            <Field label="Licence">{p.licence?.licence ? 'Confirmed' : 'Not confirmed yet'}</Field>
            <Field label="Utility Management">{activeMove ? <>Active {activeMove.type.replace('-', ' ')} <a onClick={() => nav(`${base}/agent_manage_property/${id}/utilities`)}>View details</a></> : 'No active moves'}</Field>
            <Field label="Service level">{SERVICE_LEVEL[p.serviceLevel] || SERVICE_LEVEL[d.managementServiceLevel]}</Field>
            <Field label="Bedrooms">{d.bedrooms > 0 ? d.bedrooms : null}</Field>
            <Field label="Furnishing">{d.furnishing}</Field>
            <Field label="Bill responsibility">{d.propertyService?.billResponsibility}</Field>
            <Field label="Electricity MPAN">{d.propertyService?.mpan}</Field>
            <Field label="Gas MPRN">{d.propertyService?.mprn}</Field>
            <Field label="Rent protection">{p.rpPolicies.length ? p.rpPolicies.map(x => <Badge key={x.id} tone={POLICY_STATUS[x.policyStatus]?.[1]}>{x.uniqueReferenceNumber} · {x.policyStatus}</Badge>) : 'Not covered'}</Field>
          </Card>
          <Card title="Landlords" extra={<a>Manage landlords</a>}>
            {p.landlords.length ? p.landlords.map(l => <Field key={l.id} label={l.name}><Link to={`${base}/landlords/${l.id}`}>View</Link></Field>) : <p className="muted">No landlord linked</p>}
            <h3 style={{ marginTop: 26 }}>Let us manage the void period utility bills</h3>
            <p className="muted">We'll update energy, water and council tax bills during the void period. Ahead of the new tenancy starting, we'll also manage the utility admin.</p>
            <Button variant="outline">Add a move out</Button>
          </Card>
        </div>
        <Card title={`Tenancies (${p.tenancies.length})`} extra={<Button>Add new tenancy</Button>}>
          <DataTable rows={[...p.tenancies].sort((x, y) => y.tenancy.startDate.localeCompare(x.tenancy.startDate))} onRowClick={t => nav(`${base}/tenancy/${t.id}/overview`)} columns={[
            { key: 's', title: 'Start date', render: t => fmtDate(t.tenancy.startDate) },
            { key: 'e', title: 'End date', render: t => fmtDate(t.tenancy.endDate) },
            { key: 't', title: 'Type', render: t => TENANCY_TYPES[t.tenancy.type] },
            { key: 'st', title: 'Status', render: t => STAGES[t.tenancy.stage] },
            { key: 'n', title: 'Tenants', render: t => (t.detail?.tenants || []).map(x => x.contactDetails?.fullname).join(', ') || t.tenancy.tenants.length },
          ]} />
        </Card>
      </>}

      {tab === 'documents' && <>
        <Card className="hero"><div><h2>Streamline your compliance <Badge tone="blue">New</Badge></h2><p>With just a click, secure the certificates you need with Safe2.</p><Button>Purchase property certificates</Button></div><div className="art" /></Card>
        <Card title="Property documents" extra={<Button variant="outline">Upload from device</Button>}>
          <DataTable rows={d.files || []} empty="No documents" columns={[
            { key: 'n', title: 'File', render: f => <a href={f.fileUrl} target="_blank" rel="noreferrer">{f.fileName}</a> },
            { key: 't', title: 'Type', render: f => CERT_TYPES[f.fileType] || f.fileType },
            { key: 'e', title: 'Expiry date', render: f => f.expiresAt ? fmtDate(f.expiresAt) : '-' },
            { key: 's', title: 'Status', render: f => { const [l, t] = certStatus(f.expiresAt); return f.fileType.endsWith('certificate') ? <Badge tone={t}>{l}</Badge> : '-'; } },
          ]} />
        </Card>
      </>}

      {tab === 'applications' && (
        <Card title="Applications" extra={<Button>Send form</Button>}>
          <DataTable rows={p.applications} empty="No pre-qualification applications for this property" columns={[
            { key: 'n', title: 'Applicant', render: x => <><div>{x.applicantName}</div><div className="sub">{x.applicantEmail}</div></> },
            { key: 'd', title: 'Date sent', render: x => fmtDate(x.dateFormSent) },
            { key: 's', title: 'Status', render: x => x.applicationIsComplete ? 'Completed' : 'Pending' },
          ]} />
        </Card>
      )}

      {tab === 'licence' && (
        <Card title="Licence">
          <p>Supporting landlords with licensing? Generate revenue, save time and avoid council fines with Licence Applications. Stay compliant across your whole portfolio — monitor licence requirements in real time.</p>
          <p><b>10 of 10</b> checks left this month</p>
          <div style={{ display: 'flex', gap: 10 }}><Button>Check licence requirements</Button><Button variant="outline">Get a licence</Button><Button variant="outline">Get a free portfolio audit</Button></div>
          <Field label="Property status">{p.licence?.licenceRequirement ? JSON.stringify(p.licence.licenceRequirement) : 'Not yet checked'}</Field>
          <Field label="HMO">{d.isHmo ? `Yes (licence expires ${fmtDate(d.hmoLicenceExpiryDate)})` : 'No'}</Field>
        </Card>
      )}

      {tab === 'utilities' && <MovesPanel moves={p.moves} nav={nav} />}
    </Page>
  );
}
