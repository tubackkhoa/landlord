import { useState } from 'react';
import { FORM_4A, FREQUENCY } from '../../../shared/tenancy';
import { Badge, Button, Card, DataTable, Field, Form, Modal, ResourceTable } from '../../components/ui';
import { api, fmtDate, isoDay, money } from '../../lib/api';
import { cols } from './Tenancies';

const reviewOf = t => t.detail?.['rent-review'] || {};
const lastReview = t => reviewOf(t).rentReviews?.at(-1);

export function RentReviews({ onOpen }) {
  return (
    <ResourceTable
      resource="tenancies"
      params={{ view: 'current', sort: '-tenancy.startDate' }}
      onRowClick={r => onOpen(r, 'rent-reviews')}
      columns={[
        cols()[0],
        { key: 'r', title: 'Monthly rent', render: t => money(t.detail?.main?.monthlyRentalAmount) },
        { key: 'l', title: 'Last change', render: t => (lastReview(t) ? fmtDate(lastReview(t).effectiveDate) : '-') },
        {
          key: 'rv',
          title: 'Review',
          render: t => {
            const c = reviewOf(t).currentRentReview;
            return c ? (
              <Badge tone="amber">
                {money(c.rent, false)} from {fmtDate(c.effectiveDate)}
              </Badge>
            ) : (
              'None'
            );
          },
        },
      ]}
    />
  );
}

export function RentReview({ t, act, reload }) {
  const [edit, setEdit] = useState(false),
    r = t.detail?.['rent-review'] || {},
    now = r.currentRentReview,
    assured = ['ASSURED', 'AST'].includes(t.tenancy.type),
    path = `/tenancies/${t.id}/rent-review`;
  return (
    <Card
      title="Rent reviews"
      extra={
        t.tenancy.stage === 6 && (
          <Button onClick={() => setEdit(true)}>{now ? 'Change review' : 'Start a review'}</Button>
        )
      }
    >
      <Field label="Rent now">{money(t.detail?.main?.monthlyRentalAmount)}</Field>
      {now ? (
        <>
          <Field label="New rent">
            {money(now.rent, false)} from {fmtDate(now.effectiveDate)}
          </Field>
          <Field label="Notice given to the tenants on">{fmtDate(now.servedOn)}</Field>
          {now.billsIncluded && <Field label="Bills in the rent">{now.billsNote || 'Yes'}</Field>}
          <Field label="Started">
            {fmtDate(now.startedAt)} by {now.startedBy}
          </Field>
          <p style={{ display: 'flex', gap: 10 }}>
            <Button
              disabled={now.effectiveDate > isoDay()}
              onClick={() => act(() => api(path + '/apply', { method: 'POST' }))}
            >
              Apply the new rent
            </Button>
            <Button
              variant="ghost"
              onClick={() => confirm('Cancel this rent review?') && act(() => api(path, { method: 'DELETE' }))}
            >
              Cancel review
            </Button>
          </p>
          {now.effectiveDate > isoDay() && (
            <p className="muted">
              You can apply it from {fmtDate(now.effectiveDate)}. Until then the rent stays the same.
            </p>
          )}
        </>
      ) : (
        <Field label="Status">
          {t.tenancy.stage === 6 ? 'No review in progress' : 'Available once the tenancy is complete'}
        </Field>
      )}
      {assured && (
        <p className="muted">
          In England a rent increase needs the official notice,{' '}
          <a href={FORM_4A} target="_blank" rel="noreferrer">
            Form 4A on GOV.UK
          </a>
          , given to the tenants at least 2 months before. The rent can go up once a year, not in the first year, and
          the new rent starts on the first day of a rent period. This site records it; you give the notice.
        </p>
      )}
      <DataTable
        rows={(r.rentReviews || []).map((x, i) => ({ ...x, id: i })).reverse()}
        empty="No earlier reviews"
        columns={[
          { key: 'd', title: 'From', render: x => fmtDate(x.effectiveDate) },
          { key: 'o', title: 'Old rent', render: x => (x.previousRent != null ? money(x.previousRent, false) : '-') },
          { key: 'n', title: 'New rent', render: x => (x.rent != null ? money(x.rent, false) : '-') },
          { key: 'b', title: 'Applied by', render: x => x.appliedBy || '-' },
        ]}
      />
      {edit && (
        <Modal title={now ? 'Change review' : 'Start a rent review'} onClose={() => setEdit(false)}>
          <Form
            initial={now || { servedOn: isoDay() }}
            fields={[
              { name: 'lastIncrease', label: 'Last rent increase in this tenancy (empty = never)', type: 'date' },
              {
                name: 'rent',
                label: `New rent, paid ${(FREQUENCY[t.detail?.main?.rentDetails?.paymentFrequency] || FREQUENCY['every-calendar-month']).toLowerCase()} (£)`,
                type: 'number',
                required: true,
              },
              { name: 'servedOn', label: 'Notice given to the tenants on', type: 'date', required: true },
              { name: 'effectiveDate', label: 'New rent starts on', type: 'date', required: true },
              { name: 'billsIncluded', label: 'Bills are included in the rent', type: 'checkbox' },
              { name: 'billsNote', label: 'Which bills, and how much of the rent?', show: v => v.billsIncluded },
            ]}
            onSubmit={async v => {
              await api(path, { method: 'PUT', body: v });
              setEdit(false);
              reload();
            }}
          />
        </Modal>
      )}
    </Card>
  );
}
