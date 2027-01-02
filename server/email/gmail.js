// Sends email from the Gmail account an agent connects under Manage branch > Integrations.
// Uses the Gmail API over HTTPS (the server's host blocks the SMTP ports) and the same Google client as social login.
// The refresh token is stored encrypted in its own table: /api/kv must never be able to return it.
import crypto from 'node:crypto';
import { cookie, parseCookies } from '../auth/auth.js';
import { newState, sharedOrigin } from '../auth/oauth-relay.js';
import { db, origin } from '../core/db.js';
import { sealer } from '../core/secrets.js';

const env = process.env;
const SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FLOW = 'gl_gmail',
  FLOW_PATH = '/api/gmail';

const { seal, unseal } = sealer(() => env.GOOGLE_CLIENT_SECRET, 'gmail-refresh-token');

const available = () => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const account = () => db.prepare('SELECT * FROM gmail WHERE id = 1').get();
const redirectUri = () => `${sharedOrigin()}/api/gmail/callback`;

export function gmailStatus() {
  const a = account();
  return {
    available: available(),
    ready: !!(available() && a && !a.broken),
    email: a?.email || null,
    needsReconnect: !!a?.broken,
    connectedAt: a?.connected_at || null,
    connectedBy: a?.connected_by || null,
  };
}

const post = (url, body, headers = {}) =>
  fetch(url, { method: 'POST', body, headers, signal: AbortSignal.timeout(15000) });

async function tokenRequest(params) {
  const r = await post(
    TOKEN_URL,
    new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...params }),
  );
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Google refused access (${out.error || r.status})`), { code: out.error });
  return out;
}

const RECONNECT = 'Gmail access has expired or was removed. Connect Gmail again under Manage branch > Integrations';
let access = null; // { token, until, sealed }: short-lived, so only kept in memory

async function accessToken() {
  const a = account();
  if (!a || !available()) throw new Error("Gmail isn't connected");
  if (a.broken) throw new Error(RECONNECT);
  if (access?.sealed === a.token && access.until > Date.now()) return access.token;
  let refresh;
  const broken = () => {
    db.prepare('UPDATE gmail SET broken = 1 WHERE token = ?').run(a.token);
    return new Error(RECONNECT);
  };
  try {
    refresh = unseal(a.token);
  } catch {
    throw broken();
  } // the client secret was changed
  try {
    const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh });
    access = { token: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000, sealed: a.token };
    return access.token;
  } catch (e) {
    throw e.code === 'invalid_grant' ? broken() : e;
  }
}

// Header text as RFC 2047 encoded words of at most 75 characters, never splitting a character
function word(text) {
  const parts = [''];
  for (const ch of text) {
    if (Buffer.byteLength(parts.at(-1) + ch) > 42) parts.push('');
    parts[parts.length - 1] += ch;
  }
  return parts.map(p => `=?UTF-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n ');
}
const ADDRESS = /^[^\s@<>,;:"\\()[\]]+@[^\s@<>,;:"\\()[\]]+$/; // one plain address, so nothing can be added to the headers

export function mime({ from, fromName, to, replyTo, subject, text, html, attachments = [] }) {
  if (!ADDRESS.test(to)) throw new Error('That email address is not valid');
  const b = 'b' + crypto.randomBytes(12).toString('hex'),
    outer = 'm' + b;
  const part = (type, s) =>
    `--${b}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(s).toString('base64').replace(/.{76}/g, '$&\r\n')}\r\n`;
  const file = a =>
    `--${outer}\r\nContent-Type: ${a.mime}\r\nContent-Disposition: attachment; filename*=UTF-8''${encodeURIComponent(a.fileName).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())}\r\nContent-Transfer-Encoding: base64\r\n\r\n${a.content.toString('base64').replace(/.{76}/g, '$&\r\n')}\r\n`;
  return (
    [
      `From: ${word(fromName)} <${from}>`,
      `To: ${to}`,
      ...(ADDRESS.test(replyTo || '') ? [`Reply-To: ${replyTo}`] : []),
      `Subject: ${word(subject)}`,
      'MIME-Version: 1.0',
      ...(attachments.length ? [`Content-Type: multipart/mixed; boundary=${outer}`, '', `--${outer}`] : []),
      `Content-Type: multipart/alternative; boundary=${b}`,
      '',
      '',
    ].join('\r\n') +
    part('text/plain', text) +
    part('text/html', html) +
    `--${b}--\r\n` +
    (attachments.length ? attachments.map(file).join('') + `--${outer}--\r\n` : '')
  );
}

// -> { status: 'sent', providerId } or { status: 'failed', error }
export async function sendGmail(message) {
  try {
    const token = await accessToken();
    const content = Buffer.from(mime({ ...message, from: account().email })),
      authorization = `Bearer ${token}`;
    // the plain call only takes small messages; attachments go through Gmail's upload address
    const r = message.attachments?.length
      ? await fetch('https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media', {
          method: 'POST',
          body: content,
          headers: { authorization, 'content-type': 'message/rfc822' },
          signal: AbortSignal.timeout(60000),
        })
      : await post(
          'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
          JSON.stringify({ raw: content.toString('base64url') }),
          { authorization, 'content-type': 'application/json' },
        );
    const out = await r.json().catch(() => ({}));
    if (r.status === 401) access = null;
    return r.ok
      ? { status: 'sent', providerId: out.id }
      : { status: 'failed', error: out.error?.message || `Gmail answered ${r.status}` };
  } catch (e) {
    return {
      status: 'failed',
      error:
        e.name === 'TimeoutError'
          ? 'Gmail did not answer'
          : e instanceof TypeError
            ? 'Could not reach Gmail'
            : e.message,
    };
  }
}

// Agent only: registered after requireRole('agent')
export function gmailRoutes(app, { settingsPage, testMessage }) {
  app.get('/api/gmail/start', (req, res) => {
    const back = `${origin()}/#${settingsPage}`;
    if (!available()) return res.redirect(`${back}?gmail=unavailable`);
    const flow = { state: newState(), verifier: crypto.randomBytes(32).toString('base64url') };
    res.setHeader('set-cookie', cookie(req, FLOW, JSON.stringify(flow), 600, FLOW_PATH));
    res.redirect(
      'https://accounts.google.com/o/oauth2/v2/auth?' +
        new URLSearchParams({
          client_id: env.GOOGLE_CLIENT_ID,
          redirect_uri: redirectUri(),
          response_type: 'code',
          scope: `openid email ${SCOPE}`,
          state: flow.state,
          code_challenge: crypto.createHash('sha256').update(flow.verifier).digest('base64url'),
          code_challenge_method: 'S256',
          access_type: 'offline',
          prompt: 'consent select_account', // consent: Google only returns a refresh token when it asks
        }),
    );
  });

  app.get(['/api/gmail/finish', '/api/gmail/callback'], async (req, res) => {
    let flow = null;
    try {
      flow = JSON.parse(parseCookies(req.headers.cookie)[FLOW]);
    } catch {
      /* missing or expired */
    }
    const done = result => {
      res.setHeader('set-cookie', cookie(req, FLOW, '', 0, FLOW_PATH));
      res.redirect(`${origin()}/#${settingsPage}?gmail=${result}`);
    };
    const { code, state, error } = req.query;
    if (!available() || !flow?.state || state !== flow.state) return done('expired');
    if (error || typeof code !== 'string') return done('cancelled');
    try {
      const t = await tokenRequest({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri(),
        code_verifier: flow.verifier,
      });
      if (!t.scope?.split(' ').includes(SCOPE)) return done('no_permission'); // the box can be left unticked
      const email = JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url')).email; // straight from Google over HTTPS
      if (!t.refresh_token || !ADDRESS.test(email || '')) return done('failed');
      db.prepare(
        'INSERT OR REPLACE INTO gmail (id, email, token, connected_at, connected_by, broken) VALUES (1, ?, ?, ?, ?, 0)',
      ).run(email, seal(t.refresh_token), new Date().toISOString(), req.user.name);
      done('connected');
    } catch (e) {
      console.error('connecting Gmail failed:', e.message);
      done('failed');
    }
  });

  app.get('/api/gmail/status', (req, res) => res.json(gmailStatus()));
  app.post('/api/gmail/test', async (req, res) => {
    // goes to the connected account itself
    if (!gmailStatus().ready) return res.status(503).json({ error: "Gmail isn't connected" });
    const to = account().email,
      r = await sendGmail({ ...testMessage(), to });
    if (r.status === 'sent') return res.json({ to });
    console.error('test email failed:', r.error);
    res.status(502).json({ error: r.error });
  });
  app.delete('/api/gmail', async (req, res) => {
    const a = account();
    db.exec('DELETE FROM gmail');
    access = null;
    if (a)
      try {
        await post('https://oauth2.googleapis.com/revoke', new URLSearchParams({ token: unseal(a.token) }));
      } catch {
        /* already forgotten here */
      }
    res.json(gmailStatus());
  });
}
