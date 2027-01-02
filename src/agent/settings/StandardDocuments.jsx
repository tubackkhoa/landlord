// Manage branch > Tenant documents: sent with the first email of every new tenancy
import { useState } from 'react';
import { readFile } from '../../components/crud/fields';
import { Button, Card, DataTable, Form, Modal } from '../../components/ui';
import { api, fmtDate, useApi } from '../../lib/api';

const TYPES = [
  ['guide', 'Tenancy Guide'],
  ['other', 'Other document'],
];

export function StandardDocuments({ isAdmin }) {
  const { data, reload } = useApi('/standard-documents'),
    [add, setAdd] = useState(false),
    [err, setErr] = useState('');
  const remove = async f => {
    setErr('');
    if (!confirm(`Remove ${f.fileName}? Tenants who already have it keep it.`)) return;
    try {
      await api(`/standard-documents/${f.fileId}`, { method: 'DELETE' });
    } catch (e) {
      setErr(e.message);
    }
    reload();
  };
  return (
    <Card title="Tenant documents" extra={isAdmin && <Button onClick={() => setAdd(true)}>Add document</Button>}>
      <p>
        These go to the tenants of every new tenancy, with the first email. Without your own Tenancy Guide, tenants get
        a link to the GOV.UK guide for tenants.
      </p>
      <p className="muted">
        Certificates belong to the property, and the tenancy agreement to the tenancy: add those there.
      </p>
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      <DataTable
        rows={(data || []).map(f => ({ ...f, id: f.fileId }))}
        empty="No documents yet"
        columns={[
          {
            key: 'n',
            title: 'File',
            render: f => (
              <a href={f.fileUrl} target="_blank" rel="noreferrer">
                {f.fileName}
              </a>
            ),
          },
          { key: 't', title: 'Type', render: f => Object.fromEntries(TYPES)[f.type] },
          { key: 'a', title: 'Added', render: f => `${fmtDate(f.addedAt)}, ${f.addedBy}` },
          ...(isAdmin
            ? [
                {
                  key: 'x',
                  title: '',
                  render: f => (
                    <button className="btn ghost sm" onClick={() => remove(f)}>
                      Remove
                    </button>
                  ),
                },
              ]
            : []),
        ]}
      />
      {!isAdmin && <p className="muted">An agency admin can change these.</p>}
      {add && (
        <Modal title="Add document" onClose={() => setAdd(false)}>
          <Form
            initial={{ type: 'guide' }}
            submitLabel="Add document"
            fields={[
              { name: 'type', label: 'Document type', type: 'select', required: true, options: TYPES },
              {
                name: 'file',
                label: 'File (PDF, image or Word, up to 10 MB)',
                type: 'file',
                required: true,
                accept: '.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx',
              },
            ]}
            onSubmit={async v => {
              await api('/standard-documents', {
                method: 'POST',
                body: { type: v.type, fileName: v.file.name, data: await readFile(v.file) },
              });
              setAdd(false);
              reload();
            }}
          />
        </Modal>
      )}
    </Card>
  );
}
