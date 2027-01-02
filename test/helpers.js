import path from 'node:path';
import net from 'node:net';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { hashPassword } from '../server/core/passwords.js';

const ROOT = path.join(import.meta.dirname, '..');
const freePort = () =>
  new Promise(r => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => r(port));
    });
  });

// Two agencies: alpha (ann@alpha.co / alpha-password) and beta (bob@beta.co / beta-password)
export async function startServer(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'platform-')),
    port = await freePort();
  const env = {
    PATH: process.env.PATH,
    DATA_DIR: dir,
    PORT: port,
    HOST: '127.0.0.1',
    PLATFORM_DOMAIN: 'test.local',
    OAUTH_ORIGIN: 'http://signin.test.local',
    GOOGLE_CLIENT_ID: 'id',
    GOOGLE_CLIENT_SECRET: 'secret',
    ...extra,
    PLATFORM_ADMIN_USERNAME: 'boss',
    PLATFORM_ADMIN_PASSWORD_HASH: await hashPassword('boss-password'),
  };
  const setup = `const { createAgency } = await import('./server/platform/agencies.js');
    await createAgency({ subdomain: 'alpha', name: 'Alpha Homes', email: 'hi@alpha.co', admin: { name: 'Ann Alpha', email: 'ann@alpha.co', password: 'alpha-password' } });
    await createAgency({ subdomain: 'beta', name: 'Beta Lets', email: 'hi@beta.co', admin: { name: 'Bob Beta', email: 'bob@beta.co', password: 'beta-password' } });`;
  await new Promise((ok, no) =>
    spawn(process.execPath, ['--input-type=module', '-e', setup], { cwd: ROOT, env, stdio: 'inherit' }).on('exit', c =>
      c ? no(new Error('setup failed')) : ok(),
    ),
  );
  let log = '';
  const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env });
  child.stdout.on('data', d => {
    log += d;
  });
  child.stderr.on('data', d => {
    log += d;
  });
  // node's fetch can't set Host, so requests are made by hand
  const req = (host, method, url, body, cookie, headers = {}) =>
    new Promise((ok, no) => {
      const r = http.request(
        {
          host: '127.0.0.1',
          port,
          method,
          path: url,
          headers: { host, ...(body && { 'content-type': 'application/json' }), ...(cookie && { cookie }), ...headers },
        },
        res => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', d => {
            text += d;
          });
          res.on('end', () => {
            let json;
            try {
              json = JSON.parse(text);
            } catch {
              /* not json */
            }
            ok({
              status: res.statusCode,
              text,
              json,
              headers: new Headers(Object.entries(res.headers).map(([k, v]) => [k, String(v)])),
              cookies: (res.headers['set-cookie'] || []).map(c => c.split(';')[0]),
            });
          });
        },
      );
      r.on('error', no);
      r.end(body && JSON.stringify(body));
    });
  for (let i = 0; !log.includes('listening'); i++) {
    if (i > 100 || child.exitCode != null) throw new Error('server did not start: ' + log);
    await new Promise(r => setTimeout(r, 50));
  }
  const as = (host, cookie) => Object.assign((m, u, b) => req(host, m, u, b, cookie), { cookie });
  return {
    req,
    as,
    dir,
    log: () => log,
    stop: () => {
      child.kill();
      fs.rmSync(dir, { recursive: true, force: true });
    },
    async login(sub, username, password) {
      // A temporary password is replaced by itself + '!own', which later sign-ins with the temporary one then use
      const host = `${sub}.test.local`,
        go = p => req(host, 'POST', '/api/auth/login', { role: 'agent', username, password: p }),
        own = password + '!own';
      let r = await go(password);
      if (r.status === 401) r = await go(own);
      if (r.status !== 200) throw new Error(`login ${r.status} ${r.text}`);
      const u = as(host, r.cookies[0]);
      if (r.json.user.mustChangePassword) {
        const c = await u('POST', '/api/auth/password', { current: password, password: own });
        if (c.status !== 200) throw new Error(c.text);
      }
      return u;
    },
  };
}
