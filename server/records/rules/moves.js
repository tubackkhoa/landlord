// See ../index.js for what build, after and remove do
import { repo } from '../../core/db.js';
import { lineAddr } from '../../core/format.js';
import { fail } from '../../core/http.js';
import { need, oneOf, validDate } from '../../core/validate.js';
import { property } from '../lookups.js';

export const movesRules = {
  build(b, prev, ctx) {
    const n = {
      type: 'move-out',
      tenancyId: null,
      vacantPeriodId: null,
      billingDetails: null,
      createdBy: ctx.user?.name || 'Agent',
      createdAt: new Date().toISOString(),
      ...prev,
      ...b,
    };
    oneOf(n.type, ['move-in', 'move-out'], 'Move type');
    need(n, { moveDate: 'Move date' });
    n.moveDate = validDate(n.moveDate, 'Move date').slice(0, 10);
    const p = property(n.propertyId);
    let t = null;
    if (n.tenancyId) {
      t = repo.get('tenancies', n.tenancyId);
      const kept = prev && String(prev.tenancyId) === String(n.tenancyId) && +prev.propertyId === p.id;
      if (!kept && t?.property.id !== p.id) fail(400, 'That tenancy is not at this property');
    }
    const shift = d => new Date(new Date(n.moveDate).getTime() + d * 864e5).toISOString().slice(0, 10);
    n.propertyId = String(p.id);
    n.tenancyId = n.tenancyId ? String(n.tenancyId) : null;
    n.propertyAddress = lineAddr(p.address); // ids are strings here, as captured
    n.utilityMoves ||= ['council', 'water', 'electricity', 'gas'].map((type, i) => ({
      id: `${Date.now()}${i}`,
      provider: null,
      type,
      status: 'created',
      statusReason: null,
      notifyOnly: false,
      moveSentAt: null,
      supplier: null,
      msn: null,
    }));
    if (!Array.isArray(n.utilityMoves) || n.utilityMoves.some(u => !u?.type || !u.status))
      fail(400, 'Utilities need a type and a status');
    if (!prev || String(prev.tenancyId) !== String(n.tenancyId))
      n.contacts = [
        ...repo.getMany('landlords', p.landlordIds).map(l => ({
          id: `l${l.id}`,
          type: 'landlord',
          tenantId: null,
          firstName: l.detail?.contactDetails?.forename || l.name,
          lastName: l.detail?.contactDetails?.surname || '',
        })),
        ...(t?.detail?.tenants || []).map(x => ({
          id: `t${x.id}`,
          type: 'tenant',
          tenantId: String(x.id),
          firstName: x.contactDetails?.forename,
          lastName: x.contactDetails?.surname,
        })),
      ];
    n.meterReadingRange =
      prev?.moveDate === n.moveDate
        ? prev.meterReadingRange
        : { allowed: true, startDate: shift(-5), endDate: shift(5) };
    const read = k => ({
      required: k === 'electricity',
      ...prev?.meterReadingRequirements?.[k],
      ...(n.meterReadings && { provided: !!n.meterReadings[k] }),
      ...(!prev && !n.meterReadings && { provided: false }),
    });
    n.meterReadingRequirements = { gas: read('gas'), electricity: read('electricity') };
    return n;
  },
};
