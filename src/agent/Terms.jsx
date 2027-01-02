// Terms of Business: agreed between the agency and a landlord, who reads and signs them in the landlord hub.
import { useState } from 'react';
import { RowActions, useCrud } from '../components/crud';
import { TermsView } from '../components/TermsForm';
import { Badge, Button, Field, Modal, Page, ResourceTable } from '../components/ui';
import { api, fmtDate, SERVICE_LEVEL } from '../lib/api';

export default function Terms() {
  const [open, setOpen] = useState(null),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(null),
    crud = useCrud((mode, r) => mode === 'add' && setOpen(r));
  const show = r => {
    setMsg(null);
    setOpen(r);
  };
  const email = async () => {
    setBusy(true);
    try {
      setMsg({ ok: `Sent to ${(await api(`/terms/${open.id}/email`, { method: 'POST' })).sentTo}.` });
    } catch (e) {
      setMsg({ err: e.message });
    }
    setBusy(false);
  };
  return (
    <Page
      title="Terms of Business"
      sub="The landlord reads and signs these in the landlord hub. Signed terms can't be changed."
      actions={<Button onClick={() => crud.add('terms')}>Add terms</Button>}
    >
      {crud.ui}
      <ResourceTable
        resource="terms"
        version={crud.version}
        params={{ sort: '-createdAt' }}
        onRowClick={show}
        columns={[
          {
            key: 'l',
            title: 'Landlord',
            render: r => (
              <>
                <div>{r.landlord}</div>
                <div className="sub">{r.address}</div>
              </>
            ),
          },
          { key: 's', title: 'Service level', render: r => SERVICE_LEVEL[r.serviceLevel] },
          {
            key: 'f',
            title: 'Fee',
            render: r => (r.managementFee === 'None' ? 'None' : `${r.managementFee}, ${r.feeFrequency.toLowerCase()}`),
          },
          { key: 'c', title: 'Added', render: r => fmtDate(r.createdAt) },
          {
            key: 'st',
            title: 'Status',
            render: r =>
              r.status === 'signed' ? (
                <Badge tone="green">Signed {fmtDate(r.signedAt)}</Badge>
              ) : (
                <Badge tone="amber">Waiting for the landlord</Badge>
              ),
          },
          {
            key: '_',
            title: '',
            render: r =>
              r.status === 'signed' ? (
                <span onClick={e => e.stopPropagation()}>
                  <button className="btn ghost sm" onClick={() => crud.del('terms', r)}>
                    Delete
                  </button>
                </span>
              ) : (
                <RowActions crud={crud} r="terms" row={r} />
              ),
          },
        ]}
      />
      {open && (
        <Modal wide title={`Terms of Business with ${open.landlord}`} onClose={() => setOpen(null)}>
          <Field label="Signed">
            {open.status === 'signed' ? `By ${open.signedBy} on ${fmtDate(open.signedAt)}` : 'Not yet'}
          </Field>
          <TermsView x={open} />
          {msg?.err && (
            <p className="error" role="alert">
              {msg.err}
            </p>
          )}
          {msg?.ok && <p role="status">{msg.ok}</p>}
          {open.status !== 'signed' && (
            <>
              <p className="muted">
                {open.emailedAt
                  ? `The landlord was emailed on ${fmtDate(open.emailedAt)}.`
                  : 'The landlord has not been emailed yet. Check the terms first.'}
              </p>
              <Button disabled={busy} onClick={email}>
                {busy ? 'Sending…' : 'Email the landlord to sign'}
              </Button>
            </>
          )}
        </Modal>
      )}
    </Page>
  );
}
