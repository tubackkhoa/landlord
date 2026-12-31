// Outside services that an agency connects with its own keys (Manage branch > Integrations). Each has a test key and a live key,
// and a switch for which one is in use. Keys are stored encrypted in their own table and are never sent back to the browser.
// A new service is one more line in PROVIDERS and its own file next to stripe.js.
import crypto from 'node:crypto';
import { db, repo } from './db.js';
import { fail } from './crud.js';
import { log } from './audit.js';
import { checkKey } from './stripe.js';

export const PROVIDERS = { stripe: { name: 'Stripe', keys: { test: /^(sk|rk)_test_[A-Za-z0-9_]{10,250}$/, live: /^(sk|rk)_live_[A-Za-z0-9_]{10,250}$/ }, check: checkKey } };
const MODES = ['test', 'live'];

const secret = () => process.env.CONNECTIONS_SECRET || process.env.GOOGLE_CLIENT_SECRET;
const cipherKey = () => Buffer.from(crypto.hkdfSync('sha256', secret(), '', 'connection-keys', 32));
const seal = text => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', cipherKey(), iv), data = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64'); };
const unseal = text => { const b = Buffer.from(text, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', cipherKey(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); };

const rowOf = (provider, mode) => db.prepare('SELECT * FROM connections WHERE provider = ? AND mode = ?').get(provider, mode);
const modeOf = provider => (repo.kvGet('connection_modes') || {})[provider] || 'off'; // off, test or live
export function keyFor(provider, mode) { const row = rowOf(provider, mode); if (!row) return null; try { return unseal(row.key); } catch { return null; } } // null too when the server's secret was changed
export const activeMode = provider => { const mode = modeOf(provider); return mode !== 'off' && keyFor(provider, mode) ? mode : 'off'; };

const status = provider => ({ provider, name: PROVIDERS[provider].name, available: !!secret(), mode: activeMode(provider), keys: Object.fromEntries(MODES.map(m => { const r = rowOf(provider, m); return [m, r ? { ending: r.ending, addedAt: r.added_at, addedBy: r.added_by, broken: !keyFor(provider, m) } : null]; })) });
const providerOf = req => (Object.hasOwn(PROVIDERS, req.params.provider) ? req.params.provider : fail(404, 'not found'));
const adminOnly = req => { if (!req.user.isAdmin) fail(403, 'Only an agency admin can change the connections'); };
const setMode = (provider, mode) => repo.kvSet('connection_modes', { ...repo.kvGet('connection_modes'), [provider]: mode });

export async function saveKey(provider, key, user) {
  const p = PROVIDERS[provider]; if (!secret()) fail(503, "The server isn't set up to store keys");
  const mode = MODES.find(m => p.keys[m].test(key)) || fail(400, `This is not a secret key of ${p.name}. It starts with sk_test_, rk_test_, sk_live_ or rk_live_`);
  await p.check(key); // refuses a key that the service does not accept
  db.prepare('INSERT OR REPLACE INTO connections (provider, mode, key, ending, added_at, added_by) VALUES (?, ?, ?, ?, ?, ?)').run(provider, mode, seal(key), key.slice(-4), new Date().toISOString(), user.name);
  if (mode === 'test' && activeMode(provider) === 'off') setMode(provider, 'test'); // live is always switched on by hand
  log(user, `saved the ${mode} key of ${p.name}`); return status(provider);
}

export function connectionRoutes(app) {
  app.get('/api/connections', (req, res) => res.json(Object.keys(PROVIDERS).map(status)));
  app.put('/api/connections/:provider/key', async (req, res) => {
    adminOnly(req); res.json(await saveKey(providerOf(req), typeof req.body?.key === 'string' ? req.body.key.trim() : '', req.user));
  });
  app.delete('/api/connections/:provider/key/:mode', (req, res) => {
    adminOnly(req); const provider = providerOf(req), { mode } = req.params; if (!rowOf(provider, mode)) fail(404, 'not found');
    db.prepare('DELETE FROM connections WHERE provider = ? AND mode = ?').run(provider, mode); if (modeOf(provider) === mode) setMode(provider, 'off');
    log(req.user, `removed the ${mode} key of ${PROVIDERS[provider].name}`); res.json(status(provider));
  });
  app.put('/api/connections/:provider/mode', (req, res) => {
    adminOnly(req); const provider = providerOf(req), mode = req.body?.mode; if (!['off', ...MODES].includes(mode)) fail(400, 'Choose off, test or live'); if (mode !== 'off' && !keyFor(provider, mode)) fail(409, `Add the ${mode} key first`);
    setMode(provider, mode); log(req.user, `switched ${PROVIDERS[provider].name} to ${mode}`); res.json(status(provider));
  });
}
