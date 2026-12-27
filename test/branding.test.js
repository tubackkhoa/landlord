import { after, before, test } from 'node:test'; import assert from 'node:assert/strict'; import { startServer } from './helpers.js';
import { COLOURS, DEFAULT_THEME, contrast, themeVars } from '../shared/theme.js';
let s, ann; const U = '/api/admin/branding', THEME = { brand: '#FFDD00', link: '#ffee88', menu: '#ffffff', layout: 'top', corners: 'square' }; before(async () => { s = await startServer(); ann = await s.login('alpha', 'ann@alpha.co', 'alpha-password'); }); after(() => s.stop());
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', context = sub => s.req(`${sub}.test.local`, 'GET', '/api/context').then(r => r.json.agency);
test('a super admin sets the look; only that agency changes', async () => {
  assert.equal((await context('alpha')).theme, null); assert.equal((await s.req('alpha.test.local', 'GET', '/api/logo')).status, 404);
  assert.equal((await ann('PUT', U, { theme: THEME, logo: PNG })).status, 200); const a = await context('alpha'); assert.deepEqual(a.theme, { ...THEME, brand: '#ffdd00' });
  const logo = await s.req('alpha.test.local', 'GET', a.logo); assert.equal(logo.status, 200); assert.equal(logo.headers.get('content-type'), 'image/png'); assert.equal(logo.headers.get('x-content-type-options'), 'nosniff');
  const b = await context('beta'); assert.equal(b.theme, null); assert.equal(b.logo, null); assert.equal((await s.req('beta.test.local', 'GET', a.logo)).status, 404);
  assert.equal((await s.req('test.local', 'GET', '/api/logo')).status, 404); assert((await ann('GET', '/api/admin/log')).json.some(e => e.action === 'changed the look of the site'));
  await ann('PUT', U, { logo: PNG }); assert.notEqual((await context('alpha')).logo, a.logo, 'a new address, so browsers fetch it'); assert.equal((await context('alpha')).theme.layout, 'top');
  await ann('PUT', U, { theme: DEFAULT_THEME, logo: null }); assert.deepEqual([(await context('alpha')).theme, (await context('alpha')).logo], [null, null]);
});
test('bad input and other people are refused', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>').toString('base64'), big = Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.alloc(1100000)]).toString('base64');
  for (const b of [{}, { theme: 'x' }, { theme: { ...THEME, brand: 'red;}body{display:none' } }, { theme: { ...THEME, layout: 'x' } }, { theme: { ...THEME, corners: 1 } }, { logo: svg }, { logo: big }, { logo: 5 }]) assert.equal((await ann('PUT', U, b)).status, 400);
  assert.equal((await context('alpha')).theme, null);
  const { password } = (await ann('POST', '/api/admin/people', { name: 'Adm', email: 'adm@alpha.co', level: 'admin' })).json, adm = await s.login('alpha', 'adm@alpha.co', password); assert.equal((await adm('PUT', U, { theme: THEME })).status, 403);
  assert.equal((await s.req('alpha.test.local', 'PUT', U, { theme: THEME })).status, 401);
});
test('text stays readable on any colour', () => {
  for (const c of ['#ffffff', '#000000', '#ffee00', '#808080', '#7a7a00', '#ff0000', '#00ff00', '#62c6b5']) {
    const v = themeVars({ ...DEFAULT_THEME, ...Object.fromEntries(COLOURS.map(k => [k, c])) });
    assert(contrast(v['--teal'], v['--on-teal']) >= 3.8, c); assert(contrast(v['--navy'], '#ffffff') >= 4.5, c); assert(contrast(v['--sidebar-active'], v['--sidebar-strong']) >= 3, c); assert(contrast(v['--sidebar'], v['--sidebar-muted']) >= 3, c);
  }
  assert.deepEqual(themeVars(null), {});
});
