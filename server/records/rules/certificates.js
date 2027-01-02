// See ../index.js for what build, after and remove do
import { repo } from '../../core/db.js';
import { fail } from '../../core/http.js';
import { oneOf, validDate } from '../../core/validate.js';
import { property, save, where } from '../lookups.js';

export const certificatesRules = {
  build(b, prev) {
    const n = { certificateExpiresAt: null, ...prev, ...b };
    const p = property(n.propertyId);
    n.propertyId = p.id;
    oneOf(n.certificateType, ['eicr-certificate', 'epc-certificate', 'gas-certificate'], 'Certificate type');
    n.certificateExpiresAt = validDate(n.certificateExpiresAt, 'Expiry date');
    if (
      where('certificates', c => c.propertyId === p.id && c.certificateType === n.certificateType && c.id !== prev?.id)
        .length
    )
      fail(409, 'This property already has that certificate. Edit the existing one.');
    return { ...n, address: { ...p.address }, landlordUpload: undefined }; // agent's version now: the landlord can no longer remove it
  },
  after(n, prev) {
    // the property's document list shows the same expiry date
    if (!prev || prev.certificateExpiresAt === n.certificateExpiresAt) return;
    const p = repo.get('properties', n.propertyId);
    const files = p.detail?.files || [];
    const i = files.findLastIndex(f => f.fileType === n.certificateType);
    if (i >= 0) {
      files[i] = { ...files[i], expiresAt: n.certificateExpiresAt };
      save('properties', p.id, { detail: { ...p.detail, files } });
    }
  },
};
