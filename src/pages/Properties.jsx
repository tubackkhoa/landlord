import { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { FaBuilding } from 'react-icons/fa';
import { Page, Card, ResourceTable, Tabs, Field, DataTable, Badge, Button, NotFound, Modal, Form } from '../components/ui';
import { useApi, api, isoDay, isStored, base, addr, fmtDate, TENANCY_TYPES, STAGES, UTILITY_STATUS, SERVICE_LEVEL, CERT_TYPES, certStatus, POLICY_STATUS, site } from '../lib/api';
import { COUNTRIES } from '../lib/tenancy';
import { useCrud, actionsCol, RowActions } from '../components/crud';
import { applicationStatus, useApplicationForms } from '../components/Applications';

const PROPERTY_FILTERS = [{ name: 'status', label: 'Status', options: [['occupied', 'Occupied'], ['vacant', 'Vacant'], ['archived', 'Archived']] }, { name: 'serviceLevel', label: 'Service level', options: [['MANAGED_AND_RENT_COLLECTION', 'Fully managed'], ['RENT_COLLECTION', 'Rent collection'], ['LET', 'Let only']] }, { name: 'country', label: 'Country', options: COUNTRIES.map(x => [x, x]) }];
const BILLS = { landlord: 'Landlord', agent: 'Agent' };
const registration = d => (d.propertyRegistrationNumber ? `${d.propertyRegistrationNumber}${d.propertyRegistrationDate ? `, ${fmtDate(d.propertyRegistrationDate)}` : ''}` : d.propertyRegistrationStatus === 'window_not_open' ? 'Not open yet' : d.propertyRegistrationStatus || 'Unknown');
export function Properties() {
  const nav = useNavigate();
  const { data: ll } = useApi('/landlords', { limit: 1000 });
  const crud = useCrud((mode, p) => mode === 'add' && nav(`${base}/agent_manage_property/${p.id}/overview`));
  const names = Object.fromEntries((ll?.results || []).map(l => [l.id, l.name]));
  return (
    <Page title="Properties" sub={<><FaBuilding /> {site.agency.name}</>} actions={<Button onClick={() => crud.add('properties')}>Add property</Button>}>
      {crud.ui}
      <ResourceTable version={crud.version} resource="properties" filters={PROPERTY_FILTERS} params={{ sort: 'address.address1' }} onRowClick={r => nav(`${base}/agent_manage_property/${r.id}/overview`)} columns={[
        { key: 'a', title: 'Address', render: r => <><div>{addr(r.address)}</div><div className="sub">{(r.landlordIds || []).map(id => names[id]).filter(Boolean).join(', ')}</div></> },
        { key: 's', title: 'Service level', render: r => SERVICE_LEVEL[r.serviceLevel] || '-' },
        { key: 'st', title: 'Property status', render: r => r.archived ? <Badge>Archived</Badge> : r.currentTenancies?.length ? <Badge tone="green">Occupied</Badge> : <Badge>Vacant</Badge> },
        actionsCol(crud, 'properties'),
      ]} />
    </Page>
  );
}

export function Certificates() {
  const nav = useNavigate();
  const { data: s, reload } = useApi('/certificates-stats');
  const crud = useCrud(reload);
  const [show, setShow] = useState(null); // status filter set by the cards
  const { data: all, reload: reloadAll } = useApi(show && '/certificates', { limit: 5000 });
  useEffect(() => { if (crud.version && show) reloadAll(); }, [crud.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const cols = [
    { key: 'p', title: 'Property', render: r => addr(r.address) },
    { key: 'c', title: 'Certificate', render: r => CERT_TYPES[r.certificateType] || r.certificateType },
    { key: 'e', title: 'Expiry date', render: r => r.certificateExpiresAt ? fmtDate(r.certificateExpiresAt) : 'N/A' },
    { key: 's', title: 'Expiry status', render: r => { const [l, t] = certStatus(r.certificateExpiresAt); return <Badge tone={t}>{l}</Badge>; } },
    actionsCol(crud, 'certificates'),
  ];
  const card = (k, n, label, color) => <div className={'stat-card' + (show === k ? ' on' : '')} onClick={() => setShow(show === k ? null : k)}><span><b style={{ color }}>{n ?? 0}</b>{label}</span><a>{show === k ? 'Show all' : 'View'}</a></div>;
  const isIn = r => { const d = (r.certificateExpiresAt || '').slice(0, 10); return show === 'missing' ? !d : d && (show === 'expired' ? d < isoDay() : d >= isoDay() && d < isoDay(30)); };
  const openDocs = r => nav(`${base}/agent_manage_property/${r.propertyId}/documents`);
  return (
    <Page title="Property certificates" actions={<Button onClick={() => crud.add('documents')}>Upload certificate</Button>}>
      {crud.ui}
      <div className="stat-cards">
        {card('expired', s?.expired, 'Expired certificates', '#c33')}
        {card('expiring', s?.expiring, 'Expiring in < 30 days', '#e8a33d')}
        {card('missing', s?.missing, 'Missing certificates')}
      </div>
      <h2 style={{ margin: '10px 0 14px' }}>Certificates</h2>
      {show ? <Card><DataTable rows={all?.results.filter(isIn)} loading={!all} onRowClick={openDocs} columns={cols} empty="No certificates" /></Card>
        : <ResourceTable resource="certificates" version={crud.version} onRowClick={openDocs} columns={cols} />}
    </Page>
  );
}

export function MovesPanel({ moves, nav, crud, propertyId }) {
  const add = () => crud.add('moves', { propertyId });
  const [sel, setSel] = useState(0);
  const m = moves[sel] || moves[0];
  if (!moves.length) return <Card><p className="muted">No utility moves for this property.</p><Button onClick={add}>⊕ Add a move out</Button></Card>;
  return (
    <div className="grid side">
      <Card>
        <Button style={{ width: '100%' }} onClick={add}>⊕ Add a move out</Button>
        <h3>All moves ({moves.length})</h3>
        <div className="list-pick">
          {moves.map((x, i) => <button key={x.id} className={x === m ? 'active' : ''} onClick={() => setSel(i)}>{x.type === 'move-in' ? 'Move in' : 'Move out'} {fmtDate(x.moveDate)}</button>)}
        </div>
      </Card>
      <Card title={m.type === 'move-in' ? '➜ Move in' : '⇠ Move out'} extra={<RowActions crud={crud} r="moves" row={m} />}>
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
        {m.suppliersToldBy && <p><b>Council and suppliers</b> {m.suppliersToldBy === 'landlord' ? 'The landlord tells them.' : 'The landlord would like you to tell them.'}</p>}
        <p className="muted">Created by {m.createdBy} on {fmtDate(m.createdAt)}</p>
      </Card>
    </div>
  );
}

const LICENCE = { 'not-needed': 'Not needed', needed: 'Needed, not licensed yet', licensed: 'Licensed' };
const licenceText = l => LICENCE[l?.status] || (l?.licence ? 'Confirmed' : 'Not checked yet');
const PTABS = ['overview', 'documents', 'applications', 'licence', 'utilities'];

export function PropertyDetail() {
  const { id, tab = 'overview' } = useParams();
  const nav = useNavigate();
  const { data: p, error, reload } = useApi(`/properties/${id}/full`);
  const crud = useCrud((mode, r) => { if (mode === 'del' && r.tenancyIds) return nav(`${base}/properties`); if (mode === 'add' && r.token) forms.send(r); reload(); }); // a new application has a form to send
  const forms = useApplicationForms(crud), [licence, setLicence] = useState(false);
  if (error) return <NotFound />;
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
          <div><Button variant="ghost" onClick={() => crud.edit('properties', p)}>✎ Edit property</Button> <Button variant="ghost" onClick={() => crud.del('properties', p)}>Delete</Button></div>
        </div>
        <div style={{ marginTop: 14 }}><Badge>Property registration: {registration(d)}</Badge> {p.archived && <Badge>Archived</Badge>}</div>
      </Card>
      {crud.ui}{forms.ui}
      <Tabs items={PTABS.map(k => ({ to: `${base}/agent_manage_property/${id}/${k}`, label: k[0].toUpperCase() + k.slice(1) }))} />

      {tab === 'overview' && <>
        <div className="grid c2">
          <Card title="Summary">
            <Field label="Licence">{licenceText(p.licence)}</Field>
            <Field label="Utility Management">{activeMove ? <>Active {activeMove.type.replace('-', ' ')} <a onClick={() => nav(`${base}/agent_manage_property/${id}/utilities`)}>View details</a></> : 'No active moves'}</Field>
            <Field label="Service level">{SERVICE_LEVEL[p.serviceLevel] || SERVICE_LEVEL[d.managementServiceLevel]}</Field>
            <Field label="Property type">{d.type?.type === 'other' ? d.type.other || 'Other' : d.type?.type && d.type.type[0].toUpperCase() + d.type.type.slice(1)}</Field>
            <Field label="Bedrooms">{d.bedrooms > 0 ? d.bedrooms : d.bedrooms === 0 ? 'Studio' : null}</Field>
            <Field label="Bathrooms">{d.bathrooms}</Field>
            <Field label="Floor area">{d.internalArea ? `${d.internalArea} m²` : null}</Field>
            <Field label="Listing">{/^https?:/.test(d.listingsUrl || '') && <a href={d.listingsUrl} target="_blank" rel="noreferrer">Open the listing</a>}</Field>
            <Field label="Payment reference">{d.soReference}</Field>
            <Field label="Furnishing">{d.furnishing}</Field>
            <Field label="Bills while empty">{BILLS[d.propertyService?.billResponsibility] || 'Not decided'}</Field>
            <Field label="Gas">{d.propertyService?.hasGas ? 'Yes' : d.propertyService?.gasKnown ? 'No gas' : null}</Field>
            <Field label="Day and night meters">{d.propertyService?.hasDayNight ? 'Yes (Economy 7)' : 'No'}</Field>
            <Field label="Electricity MPAN">{d.propertyService?.mpan}</Field>
            <Field label="Gas MPRN">{d.propertyService?.mprn}</Field>
            <Field label="Rent protection">{p.rpPolicies.length ? p.rpPolicies.map(x => <Badge key={x.id} tone={POLICY_STATUS[x.policyStatus]?.[1]}>{x.uniqueReferenceNumber} · {x.policyStatus}</Badge>) : 'Not covered'}</Field>
            <Field label="Building insurance">{!p.insurance ? null : p.insurance.insuranceInPlace ? `In place${p.insurance.expiryDate ? `, until ${fmtDate(p.insurance.expiryDate)}` : ''} (from the landlord)` : `None (from the landlord)${p.insurance.noPolicyReason ? `: ${p.insurance.noPolicyReason}` : ''}`}</Field>
            <Field label="Terms of Business">{p.terms.length ? p.terms.map(x => <Badge key={x.id} tone={x.status === 'signed' ? 'green' : 'amber'}>{x.landlord} · {x.status === 'signed' ? 'signed' : 'waiting'}</Badge>) : null}</Field>
          </Card>
          <Card title="Landlords" extra={<button className="link" onClick={() => crud.edit('properties', p)}>Manage landlords</button>}>
            {p.landlords.length ? p.landlords.map(l => <Field key={l.id} label={l.name}><Link to={`${base}/landlords/${l.id}`}>View</Link></Field>) : <p className="muted">No landlord linked</p>}
            <h3 style={{ marginTop: 26 }}>Empty between tenancies?</h3>
            <p className="muted">Add a move out to keep track of the energy, water and council tax accounts.</p>
            <Button variant="outline" onClick={() => crud.add('moves', { propertyId: p.id })}>Add a move out</Button>
          </Card>
        </div>
        <Card title={`Tenancies (${p.tenancies.length})`} extra={<div className="actions"><Button variant="outline" onClick={() => crud.add('tenancies', { propertyId: p.id, type: 'EXTERNAL', stage: 6 })}>Add external tenancy</Button><Button onClick={() => crud.add('tenancies', { propertyId: p.id })}>Add new tenancy</Button></div>}>
          <DataTable rows={[...p.tenancies].sort((x, y) => y.tenancy.startDate.localeCompare(x.tenancy.startDate))} onRowClick={t => nav(`${base}/tenancy/${t.id}/overview`)} columns={[
            { key: 's', title: 'Start date', render: t => fmtDate(t.tenancy.startDate) },
            { key: 'e', title: 'End date', render: t => fmtDate(t.tenancy.tenancyEndDate || t.tenancy.endDate) },
            { key: 't', title: 'Type', render: t => TENANCY_TYPES[t.tenancy.type] },
            { key: 'st', title: 'Status', render: t => STAGES[t.tenancy.stage] },
            { key: 'n', title: 'Tenants', render: t => (t.detail?.tenants || []).map(x => x.contactDetails?.fullname).join(', ') || t.tenancy.tenants.length },
            actionsCol(crud, 'tenancies'),
          ]} />
        </Card>
      </>}

      {tab === 'documents' && <>
        <Card title="Property documents" extra={<Button variant="outline" onClick={() => crud.add('documents', { propertyId: p.id })}>Upload from device</Button>}>
          <DataTable rows={(d.files || []).map(x => ({ ...x, id: x.fileId, propertyId: p.id }))} empty="No documents" columns={[
            { key: 'n', title: 'File', render: f => <>{isStored(f.fileUrl) ? <a href={f.fileUrl} target="_blank" rel="noreferrer">{f.fileName}</a> : <>{f.fileName}<div className="sub">Details only: the file stayed in the old system. Upload it again to open it here.</div></>}{f.documentName === 'Uploaded by the landlord' && <div className="sub">Uploaded by the landlord</div>}</> },
            { key: 't', title: 'Type', render: f => CERT_TYPES[f.fileType] || f.fileType },
            { key: 'e', title: 'Expiry date', render: f => f.expiresAt ? fmtDate(f.expiresAt) : '-' },
            { key: 's', title: 'Status', render: f => { const [l, t] = certStatus(f.expiresAt); return f.fileType.endsWith('certificate') ? <Badge tone={t}>{l}</Badge> : '-'; } },
            actionsCol(crud, 'documents'),
          ]} />
        </Card>
      </>}

      {tab === 'applications' && (
        <Card title="Applications" extra={<Button onClick={() => crud.add('applications', { propertyId: p.id })}>Add application</Button>}>
          <DataTable rows={p.applications} empty="No applications for this property" columns={[
            { key: 'n', title: 'Applicant', render: x => <><div>{x.applicantName}</div><div className="sub">{x.applicantEmail}</div></> },
            { key: 'd', title: 'Date sent', render: x => fmtDate(x.dateFormSent) },
            { key: 's', title: 'Status', render: applicationStatus }, forms.col,
            actionsCol(crud, 'applications'),
          ]} />
        </Card>
      )}

      {tab === 'licence' && (
        <Card title="Licence" extra={<Button variant="outline" onClick={() => setLicence(true)}>Edit licence</Button>}>
          <Field label="Property licence">{licenceText(p.licence)}</Field>
          <Field label="Licence number">{p.licence?.number}</Field>
          <Field label="Licence expiry">{p.licence?.expiresAt && fmtDate(p.licence.expiresAt)}</Field>
          <Field label="HMO">{d.isHmo ? `Yes (licence expires ${fmtDate(d.hmoLicenceExpiryDate)})` : 'No'}</Field>
          <p className="muted">Check with the local council whether this property needs a licence, and record the answer here.</p>
        </Card>
      )}
      {licence && <Modal title="Edit licence" onClose={() => setLicence(false)}>
        <Form initial={{ status: p.licence?.status || '', number: p.licence?.number || '', expiresAt: (p.licence?.expiresAt || '').slice(0, 10) }}
          fields={[{ name: 'status', label: 'Property licence', type: 'select', options: [['', 'Not checked yet'], ...Object.entries(LICENCE)] }, { name: 'number', label: 'Licence number', show: v => v.status === 'licensed' }, { name: 'expiresAt', label: 'Licence expiry', type: 'date', show: v => v.status === 'licensed' }]}
          onSubmit={async v => { const has = v.status === 'licensed'; await api(`/properties/${p.id}`, { method: 'PUT', body: { licence: { ...p.licence, status: v.status || null, number: has ? v.number : '', expiresAt: (has && v.expiresAt) || null } } }); setLicence(false); reload(); }} />
      </Modal>}

      {tab === 'utilities' && <MovesPanel moves={p.moves} nav={nav} crud={crud} propertyId={p.id} />}
    </Page>
  );
}
