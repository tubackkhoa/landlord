// Google and Facebook only accept exact return addresses, so every agency shares the ones on OAUTH_ORIGIN.
// `state` starts with the agency's subdomain; the shared address passes the answer on to that agency's own site,
// which checks it against the visitor's cookie. The code is useless without the PKCE verifier in that cookie.
import crypto from 'node:crypto';
import { agency, origin } from '../core/db.js';
import { agencyOrigin, bySubdomain } from '../platform/agencies.js';

export const sharedOrigin = () => (process.env.OAUTH_ORIGIN || origin()).replace(/\/+$/, '');

export const newState = () => `${agency().subdomain}.${crypto.randomBytes(32).toString('base64url')}`;
const PATHS = /^\/api\/(auth\/oauth\/(google|facebook)|gmail)\/callback$/;

// Runs before the site lookup, because OAUTH_ORIGIN need not be an agency
export function oauthRelay(req, res, next) {
  const shared = process.env.OAUTH_ORIGIN && new URL(process.env.OAUTH_ORIGIN).host;
  if (!shared || req.headers.host !== shared || !PATHS.test(req.path)) return next();
  const a = bySubdomain(String(req.query.state || '').split('.')[0]);
  if (!a?.active) return next();
  const q = new URLSearchParams();
  for (const k of ['code', 'state', 'error']) if (typeof req.query[k] === 'string') q.set(k, req.query[k]);
  res.redirect(`${agencyOrigin(req, a)}${req.path.replace(/callback$/, 'finish')}?${q}`);
}
