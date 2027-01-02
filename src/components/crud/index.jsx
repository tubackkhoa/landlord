// Create / edit / delete dialogs for every agent resource.
//   const crud = useCrud(reload);  crud.add('claims', { policyId }), crud.edit('claims', row), crud.del('claims', row)
//   render {crud.ui} once; pass crud.version to ResourceTable so the list refreshes.
import { useState } from 'react';
import { addr, api, useApi } from '../../lib/api';
import { LandlordForm } from '../LandlordForm';
import { TermsForm } from '../TermsForm';
import { Form, Modal } from '../ui';
import { day } from './fields';
import { SPECS } from './specs';
import { TenancyModal } from './TenancyModal';
import '../../styles/crud.css';

export function useCrud(onDone) {
  const [d, setD] = useState(null); // { mode, r, row, preset }
  const [version, bump] = useState(0);
  const close = () => setD(null);
  const done = async (mode, result) => {
    close();
    bump(n => n + 1);
    await onDone?.(mode, result);
  };
  return {
    version,
    add: (r, preset = {}) => setD({ mode: 'add', r, preset }),
    edit: (r, row) => setD({ mode: 'edit', r, row }),
    del: (r, row) => setD({ mode: 'del', r, row }),
    ui:
      d &&
      (d.mode === 'del' ? (
        <DeleteModal d={d} close={close} done={done} />
      ) : d.r === 'tenancies' ? (
        <TenancyModal d={d} close={close} done={done} />
      ) : OWN_FORMS[d.r] ? (
        <OwnForm d={d} close={close} done={done} />
      ) : (
        <EditModal d={d} close={close} done={done} />
      )),
  };
}

// Bigger forms with their own component
const OWN_FORMS = {
  landlords: (row, onSaved) => <LandlordForm landlord={row} onSaved={onSaved} />,
  terms: (row, onSaved, preset) => <TermsForm terms={row} preset={preset} onSaved={onSaved} />,
};
const OwnForm = ({ d: { mode, r, row, preset }, close, done }) => (
  <Modal wide title={`${mode === 'edit' ? 'Edit' : 'Add'} ${SPECS[r].noun}`} onClose={close}>
    {OWN_FORMS[r](row, x => done(mode, x), preset)}
  </Modal>
);

export const RowActions = ({ crud, r, row }) => (
  <span className="row-actions" onClick={e => e.stopPropagation()}>
    <button className="btn ghost sm" onClick={() => crud.edit(r, row)}>
      Edit
    </button>
    <button className="btn ghost sm" onClick={() => crud.del(r, row)}>
      Delete
    </button>
  </span>
);

export const actionsCol = (crud, r) => ({
  key: '_a',
  title: '',
  render: row => <RowActions crud={crud} r={r} row={row} />,
});

const pathOf = (r, row) => SPECS[r].path?.(row) || '/' + r;
const idOf = (r, row) => SPECS[r].id?.(row) ?? row.id;

function DeleteModal({ d: { r, row }, close, done }) {
  const s = SPECS[r];
  return (
    <Modal title={`Delete ${s.noun}`} onClose={close}>
      <p>
        Delete <b>{s.name(row)}</b>? This cannot be undone.
      </p>
      {s.note && <p className="muted">{s.note}</p>}
      <Form
        fields={[]}
        submitLabel="Delete"
        onSubmit={async () => {
          await api(`${pathOf(r, row)}/${idOf(r, row)}`, { method: 'DELETE' });
          await done('del', row);
        }}
      />
    </Modal>
  );
}

function EditModal({ d: { mode, r, row, preset }, close, done }) {
  const s = SPECS[r],
    fields = s.fields(mode === 'edit' ? row : null),
    uses = k => fields.some(x => x.from === k);
  const P = useApi(uses('properties') ? '/options/properties' : null),
    L = useApi(uses('landlords') ? '/options/landlords' : null),
    Y = useApi(uses('policies') ? '/options/policies' : null);
  const T = useApi(uses('tenancies') ? '/tenancies' : null, {
    limit: 1000,
    'property.id': row ? +row.propertyId : preset?.propertyId,
  });
  const lists = {
    properties: P.data,
    landlords: L.data,
    policies: Y.data,
    tenancies: T.data?.results.map(t => ({
      id: t.id,
      label: `${addr(t.property.address)}, from ${day(t.tenancy.startDate)}`,
    })),
  };
  const loading = fields.some(x => x.from && !lists[x.from]);
  const withOptions = fields.map(x =>
    x.from
      ? {
          ...x,
          options: [
            ...(x.type === 'select' && !x.required ? [['', 'None']] : []),
            ...(lists[x.from] || []).map(o => [o.id, o.label]),
          ],
        }
      : x,
  );
  const submit = async v => {
    const body = await s.write(v, mode === 'edit' ? row : null);
    const out =
      mode === 'edit'
        ? await api(`${pathOf(r, row)}/${idOf(r, row)}`, { method: 'PUT', body })
        : await api(pathOf(r, v), { method: 'POST', body });
    await done(mode, out);
  };
  return (
    <Modal title={`${mode === 'edit' ? 'Edit' : 'Add'} ${s.noun}`} onClose={close}>
      {mode === 'add' && s.addNote && <p className="muted">{s.addNote}</p>}
      {loading ? (
        <p>Loading…</p>
      ) : (
        <Form
          fields={withOptions}
          initial={mode === 'edit' ? s.read(row) : { ...s.initial, ...preset }}
          onSubmit={submit}
          submitLabel={mode === 'edit' ? 'Save changes' : `Add ${s.noun}`}
        />
      )}
    </Modal>
  );
}
