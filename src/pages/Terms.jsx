// Terms of Business: agreed between the agency and a landlord, who reads and signs them in the landlord hub.
import { useState } from 'react';
import { Badge, Button, Field, Modal, Page, ResourceTable } from '../components/ui';
import { fmtDate, SERVICE_LEVEL } from '../lib/api';
import { RowActions, useCrud } from '../components/crud';

export default function Terms() {
  const crud = useCrud(), [open, setOpen] = useState(null);
  return (
    <Page title="Terms of Business" sub="The landlord reads and signs these in the landlord hub. Signed terms can't be changed." actions={<Button onClick={() => crud.add('terms')}>Add terms</Button>}>
      {crud.ui}
      <ResourceTable resource="terms" version={crud.version} params={{ sort: '-createdAt' }} onRowClick={setOpen} columns={[
        { key: 'l', title: 'Landlord', render: r => <><div>{r.landlord}</div><div className="sub">{r.address}</div></> }, { key: 's', title: 'Service level', render: r => SERVICE_LEVEL[r.serviceLevel] },
        { key: 'f', title: 'Fee', render: r => `${r.managementFee}, ${r.feeFrequency.toLowerCase()}` }, { key: 'c', title: 'Added', render: r => fmtDate(r.createdAt) },
        { key: 'st', title: 'Status', render: r => (r.status === 'signed' ? <Badge tone="green">Signed {fmtDate(r.signedAt)}</Badge> : <Badge tone="amber">Waiting for the landlord</Badge>) },
        { key: '_', title: '', render: r => (r.status === 'signed' ? <span onClick={e => e.stopPropagation()}><button className="btn ghost sm" onClick={() => crud.del('terms', r)}>Delete</button></span> : <RowActions crud={crud} r="terms" row={r} />) }]} />
      {open && <Modal wide title={`Terms of Business with ${open.landlord}`} onClose={() => setOpen(null)}>
        <Field label="Property">{open.address}</Field><Field label="Service level">{SERVICE_LEVEL[open.serviceLevel]}</Field><Field label="Fee">{open.managementFee}, {open.feeFrequency.toLowerCase()}</Field>
        <Field label="Signed">{open.status === 'signed' ? `By ${open.signedBy} on ${fmtDate(open.signedAt)}` : 'Not yet'}</Field><h3>Terms</h3><p className="long-text">{open.text}</p></Modal>}
    </Page>
  );
}
