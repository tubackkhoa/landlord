// See ../index.js for what build, after and remove do
import { shortAddress } from '../../core/format.js';
import { fail } from '../../core/http.js';
import { need, validDate } from '../../core/validate.js';
import { existing } from '../lookups.js';

// Rent received. What is due each month comes from the tenancies (tenancies/rent.js).
export const rentPaymentsRules = {
  build(b, prev, ctx) {
    const n = { note: '', ...prev, ...b },
      t = existing('tenancies', n.tenancyId, 'tenancy');
    need(n, { date: 'Date' });
    n.date = validDate(n.date, 'Date').slice(0, 10);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(n.month || '')) fail(400, 'Month is not valid');
    if (!(+n.amount > 0)) fail(400, 'Amount must be more than 0');
    return {
      ...n,
      amount: Math.round(n.amount * 100) / 100,
      tenancyId: t.id,
      propertyId: t.property.id,
      address: shortAddress(t.property),
      recordedBy: prev?.recordedBy || ctx.user?.name || 'Agent',
    };
  },
};
