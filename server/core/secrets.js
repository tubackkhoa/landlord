// Encrypts what the database must not hold in plain text (AES-256-GCM). The key is made from a server secret,
// so a copy of the database alone opens nothing. `purpose` keeps the keys of different uses apart; changing it loses what is stored.
import crypto from 'node:crypto';

export function sealer(secret, purpose) {
  const key = () => Buffer.from(crypto.hkdfSync('sha256', secret(), '', purpose, 32));
  return {
    seal(text) {
      const iv = crypto.randomBytes(12),
        c = crypto.createCipheriv('aes-256-gcm', key(), iv),
        data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64');
    },
    unseal(text) {
      const b = Buffer.from(text, 'base64'),
        d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    },
  };
}
