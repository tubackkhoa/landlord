// Social login for tenants and landlords (OAuth 2 authorization code flow, state + PKCE).
// A provider is offered only when its id and secret are set, see .env.example.
import crypto from 'node:crypto';
import { requestAccess } from './access.js';
import { cookie, createSession, parseCookies, sessionCookie, userFor } from './auth.js';
import { newState, sharedOrigin } from './oauth-relay.js';

const env = process.env;
const mock = env.NODE_ENV !== 'production' && env.OAUTH_MOCK_BASE; // tests only: a fake provider on localhost
const PROVIDERS = {
  google: {
    name: 'Google',
    id: env.GOOGLE_CLIENT_ID,
    secret: env.GOOGLE_CLIENT_SECRET,
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    profile: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile',
    params: { prompt: 'select_account' },
    email: p => (p.email_verified === true || p.email_verified === 'true') && p.email,
  },
  facebook: {
    name: 'Facebook',
    id: env.FACEBOOK_APP_ID,
    secret: env.FACEBOOK_APP_SECRET,
    authorize: 'https://www.facebook.com/dialog/oauth',
    token: 'https://graph.facebook.com/oauth/access_token',
    profile: 'https://graph.facebook.com/me?fields=id,name,email',
    scope: 'email,public_profile',
    params: { auth_type: 'rerequest' }, // asks again if email access was declined
    email: p => p.email, // Facebook only returns an email address its owner has confirmed
  },
};
if (mock)
  for (const p of Object.values(PROVIDERS))
    Object.assign(p, { authorize: mock + '/authorize', token: mock + '/token', profile: mock + '/profile' });

const enabled = id => (Object.hasOwn(PROVIDERS, id) && PROVIDERS[id].id && PROVIDERS[id].secret ? PROVIDERS[id] : null);
const site = req => `${req.protocol}://${req.get('host')}`;
const callback = id => `${sharedOrigin()}/api/auth/oauth/${id}/callback`;
const random = () => crypto.randomBytes(32).toString('base64url');
const FLOW = 'gl_oauth',
  FLOW_PATH = '/api/auth/oauth';

async function fetchJson(url, opts) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
}

export function oauthRoutes(app) {
  app.get('/api/auth/providers', (req, res) =>
    res.json(
      Object.entries(PROVIDERS)
        .filter(([id]) => enabled(id))
        .map(([id, p]) => ({ id, name: p.name })),
    ),
  );

  app.get('/api/auth/oauth/:provider/start', (req, res) => {
    const p = enabled(req.params.provider),
      { role, next } = req.query;
    if (!p || !['tenant', 'landlord'].includes(role)) return res.redirect(`${site(req)}/#/sign-in?error=unavailable`);
    const flow = {
      provider: req.params.provider,
      state: newState(),
      verifier: random(),
      role,
      next: typeof next === 'string' && /^\/(?!\/)/.test(next) ? next.slice(0, 500) : '',
    };
    res.setHeader('set-cookie', cookie(req, FLOW, JSON.stringify(flow), 600, FLOW_PATH));
    res.redirect(
      p.authorize +
        '?' +
        new URLSearchParams({
          client_id: p.id,
          redirect_uri: callback(flow.provider),
          response_type: 'code',
          scope: p.scope,
          state: flow.state,
          code_challenge: crypto.createHash('sha256').update(flow.verifier).digest('base64url'),
          code_challenge_method: 'S256',
          ...p.params,
        }),
    );
  });

  app.get(['/api/auth/oauth/:provider/finish', '/api/auth/oauth/:provider/callback'], async (req, res) => {
    const id = req.params.provider,
      p = enabled(id);
    let flow = null;
    try {
      flow = JSON.parse(parseCookies(req.headers.cookie)[FLOW]);
    } catch {
      /* missing or expired */
    }
    const clear = cookie(req, FLOW, '', 0, FLOW_PATH);
    const fail = error => {
      res.setHeader('set-cookie', clear);
      res.redirect(
        `${site(req)}/#/sign-in?` +
          new URLSearchParams({
            error,
            ...(flow?.role && { role: flow.role }),
            ...(flow?.next && { next: flow.next }),
          }),
      );
    };
    const { code, state, error } = req.query;
    if (!p || !flow?.state || flow.provider !== id || state !== flow.state) return fail('expired');
    if (error || typeof code !== 'string') return fail('cancelled');
    try {
      const token = await fetchJson(p.token, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          client_id: p.id,
          client_secret: p.secret,
          redirect_uri: callback(id),
          code_verifier: flow.verifier,
        }),
      });
      const profile = await fetchJson(p.profile, { headers: { authorization: `Bearer ${token.access_token}` } });
      const email = p.email(profile);
      if (!email) return fail('no_email');
      if (!['tenant', 'landlord'].includes(flow.role)) return fail('expired');
      if (!userFor(flow.role, email))
        return fail(requestAccess({ role: flow.role, email, name: profile.name, provider: id })); // waits for an agent's approval
      res.setHeader('set-cookie', [clear, sessionCookie(req, createSession({ role: flow.role, email, provider: id }))]);
      res.redirect(`${site(req)}/#${flow.next || '/'}`);
    } catch (e) {
      console.error(`${id} sign-in failed:`, e.message, e.cause?.code || e.cause?.message || '');
      fail('failed');
    }
  });
}
