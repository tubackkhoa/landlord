// CSV files (Manage branch > Export data)
import { repo } from '../core/db.js';

const sendCsv = (res, name, rows) => {
  const cell = v => {
    v = String(v ?? '');
    if (/^[=+@-]/.test(v) && isNaN(v)) v = "'" + v;
    return `"${v.replace(/"/g, '""')}"`;
  }; // ' stops spreadsheets running text as a formula
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename=${name}`);
  res.send(rows.map(r => r.map(cell).join(',')).join('\n'));
};

export function exportRoutes(app) {
  app.get('/api/export/claims.csv', (req, res) =>
    sendCsv(res, 'claims.csv', [
      [
        'claim_id',
        'policy',
        'property',
        'claim_date',
        'status',
        'rent_schedule',
        'amount',
        'paid_to_date',
        'last_payment',
        'notes',
      ],
      ...repo
        .all('claims')
        .map(c => [
          c.id,
          c.policyReference,
          c.address,
          c.date,
          c.status,
          c.rentSchedule,
          c.amount,
          c.paid || 0,
          c.paidDate || '',
          c.notes,
        ]),
    ]),
  );
  app.get('/api/export/tenancies.csv', (req, res) => {
    const rows = repo
      .all('tenancies')
      .map(t => [
        t.id,
        t.tenancy.type,
        t.tenancy.startDate,
        t.tenancy.tenancyEndDate || t.tenancy.endDate || '',
        t.tenancy.stage,
        Object.values(t.property.address).filter(Boolean).join(' '),
        (t.detail?.tenants || []).map(x => x.contactDetails?.fullname).join('; '),
        (t.detail?.main?.monthlyRentalAmount?.amount ?? 0) / 100,
      ]);
    sendCsv(res, 'tenancies.csv', [
      ['tenancy_id', 'type', 'start', 'end', 'stage', 'property', 'tenants', 'monthly_rent'],
      ...rows,
    ]);
  });
}
