// From "Contact tenants" to the first payment: the documents, the reference form and what each side sees. No email is really sent.
import { after, before, test } from 'node:test';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let s, agent, d;
before(async () => {
  s = await startServer();
  agent = await s.login('alpha', 'ann@alpha.co', 'alpha-password');
  d = new DatabaseSync(path.join(s.dir, 'agencies', '1.db'));
  d.exec('PRAGMA busy_timeout = 3000');
});
after(() => {
  d.close();
  return s.stop();
});
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10),
  PDF = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 test').toString('base64');
const as = (role, email) => {
  const token = crypto.randomUUID();
  d.prepare('INSERT INTO sessions (token, role, email, provider, expires_at) VALUES (?, ?, ?, ?, ?)').run(
    crypto.createHash('sha256').update(token).digest('hex'),
    role,
    email,
    'test',
    Date.now() + 1e6,
  );
  return s.as('alpha.test.local', 'gl_session=' + token);
};
const ok = async (u, m, p, b) => {
  const r = await u(m, p, b);
  assert(r.status < 300, `${m} ${p}: ${r.status} ${r.text}`);
  return r.json;
};
const connect = () =>
  d.exec(
    "INSERT OR REPLACE INTO gmail (id, email, token, connected_at, broken) VALUES (1, 'g@x.co', 'unreadable', '', 0)",
  ); // every email fails before it is sent
const doc = (extra = {}) => ({ fileName: 'a.pdf', data: PDF, ...extra });
let t, property, tom;
const list = async () =>
  Object.fromEntries((await ok(agent, 'GET', `/api/tenancies/${t.id}/checklist`)).map(x => [x.key, x.status]));
const me = () => ok(tom, 'GET', '/api/tenant/me');

test('the checklist shows what is missing, and documents reach the tenant', async () => {
  const landlord = await ok(agent, 'POST', '/api/landlords', { name: 'Lena Lord', email: 'lena@x.co' });
  property = await ok(agent, 'POST', '/api/properties', {
    address: { address1: '1 High Street', city: 'Leeds', postcode: 'LS1 1AA' },
    landlordIds: [landlord.id],
  });
  t = await ok(agent, 'POST', '/api/tenancies', {
    propertyId: property.id,
    type: 'ASSURED',
    stage: 1,
    startDate: day(10),
    monthlyRent: 1000,
    deposit: 1150,
    holdingDeposit: 200,
    tenants: [{ forename: 'Tom', surname: 'Tenant', email: 'tom@x.co', phone: '0123456789' }],
  });
  tom = as('tenant', 'tom@x.co');
  assert.deepEqual(await list(), {
    terms: 'missing',
    guide: 'link',
    'epc-certificate': 'missing',
    'eicr-certificate': 'missing',
    'gas-certificate': 'optional',
    deposit: 'later',
  });
  assert.match((await me()).documents[0].url, /^https:\/\/www\.gov\.uk\//);
  assert.equal((await me()).tenant.holdingDeposit, 200);
  const guide = await ok(agent, 'POST', '/api/standard-documents', doc({ type: 'guide', fileName: 'guide.pdf' }));
  await ok(agent, 'POST', `/api/tenancies/${t.id}/documents`, doc({ type: 'terms', fileName: 'terms.pdf' }));
  await ok(
    agent,
    'POST',
    `/api/properties/${property.id}/documents`,
    doc({ fileType: 'epc-certificate', expiresAt: day(100) }),
  );
  await ok(
    agent,
    'POST',
    `/api/properties/${property.id}/documents`,
    doc({ fileType: 'eicr-certificate', expiresAt: day(-1) }),
  );
  assert.deepEqual(await list(), {
    terms: 'ready',
    guide: 'ready',
    'epc-certificate': 'ready',
    'eicr-certificate': 'expired',
    'gas-certificate': 'optional',
    deposit: 'later',
  });
  assert.equal((await agent('POST', `/api/tenancies/${t.id}/emails`)).status, 503);
  connect();
  const { results } = await ok(agent, 'POST', `/api/tenancies/${t.id}/emails`);
  assert.deepEqual(results[0].documents, ['terms.pdf', 'guide.pdf', 'a.pdf']);
  const x = await me();
  assert.deepEqual(
    x.documents.map(y => y.type),
    ['terms', 'guide', 'epc-certificate'],
  );
  for (const y of x.documents) assert.equal((await tom('GET', y.url)).status, 200);
  assert.deepEqual(x.steps, ['yourDetails', 'tenancyDocuments', 'tenancyGuide', 'metadata', 'marketingPreferences']);
  await ok(agent, 'DELETE', `/api/standard-documents/${guide.fileId}`);
  assert.equal((await tom('GET', x.documents[1].url)).status, 200, 'these tenants keep the guide they were given');
  assert.equal((await as('tenant', 'nobody@x.co')('GET', x.documents[0].url)).status, 401);
});
test('after the application comes the reference form, which the agent passes or sends back', async () => {
  assert.equal((await me()).next.key, 'application');
  for (const [k, v] of Object.entries({
    yourDetails: {
      confirmed: true,
      electronicDocuments: true,
      firstName: 'Tom',
      lastName: 'Tenant',
      phoneNumber: '0123456789',
    },
    tenancyDocuments: { reviewed: true },
    tenancyGuide: { signature: 'Tom' },
    metadata: {
      isStudent: true,
      firstTimeRenting: false,
      propertyType: 'Terraced house',
      bedrooms: 2,
      occupants: 2,
      households: 1,
      utilitiesHelp: 'no',
    },
    marketingPreferences: {},
  }))
    await ok(tom, 'PUT', `/api/tenant/application/${k}`, v);
  assert.equal((await me()).next.key, 'references');
  const a = {
      dateOfBirth: '1990-02-03',
      currentAddress: '2 Low Road',
      housing: 'Renting',
      landlordName: 'Old Lord',
      landlordContact: 'old@x.co',
      employment: 'Employed',
      yearlyIncome: '40000',
      employerName: 'Acme',
      employerContact: 'hr@acme.co',
      consent: true,
    },
    send = b => tom('POST', '/api/tenant/references', { ...a, ...b });
  assert.match((await send()).json.error, /ID/);
  const up = await ok(tom, 'POST', '/api/tenant/references/files', doc({ type: 'id', fileName: 'passport.png' })),
    fileId = up.state.references.files[0].fileId;
  for (const b of [
    { dateOfBirth: day(-6000) },
    { landlordName: '' },
    { employerContact: '' },
    { consent: false },
    { yearlyIncome: 'x' },
    { housing: 'x' },
  ])
    assert.equal((await send(b)).status, 400, JSON.stringify(b));
  assert.equal((await send()).status, 201);
  assert((await ok(agent, 'GET', '/api/dashboard')).requests.some(x => x.type === 'references'));
  assert.equal((await me()).next, null);
  assert.equal((await send()).status, 409);
  assert.equal((await tom('DELETE', `/api/tenant/references/files/${fileId}`)).status, 409);
  assert.equal((await agent('GET', `/api/files/${fileId}`)).status, 200);
  assert.equal((await tom('GET', `/api/tenant/files/${fileId}`)).status, 404);
  assert.equal(
    (await as('landlord', 'lena@x.co')('GET', `/api/landlord/files/${fileId}`)).status,
    404,
    'landlords do not see ID',
  );
  const path = `/api/tenancies/${t.id}/tenants/${up.tenant.id}/references`;
  assert.equal((await agent('POST', path, { result: 'returned' })).status, 400);
  await ok(agent, 'POST', path, { result: 'returned', note: 'Newer payslip please' });
  let x = await me();
  assert.equal(x.next.key, 'references');
  assert.equal(x.state.references.note, 'Newer payslip please');
  assert.equal(x.state.references.answers.employerName, 'Acme');
  assert.equal((await send()).status, 201);
  await ok(agent, 'POST', path, { result: 'passed' });
  connect();
  assert((await me()).state.references.passedAt);
  assert.equal(
    (await agent('POST', `/api/tenancies/${t.id}/emails`, { type: 'next' })).status,
    400,
    'nothing to remind them of',
  );
});
test('signing, then the first payment, which only starts when everyone has signed', async () => {
  await ok(agent, 'PUT', `/api/tenancies/${t.id}`, { stage: 5 });
  const doc1 = await ok(agent, 'POST', `/api/tenancies/${t.id}/documents`, doc({ type: 'agreement' }));
  assert.equal((await me()).next.key, 'sign');
  connect();
  assert.deepEqual(
    (await ok(agent, 'POST', `/api/tenancies/${t.id}/emails`, { type: 'next' })).results.map(x => x.to),
    ['tom@x.co', 'lena@x.co'],
    'the landlord has to sign too',
  );
  await tom('GET', `/api/tenant/files/${doc1.fileId}`);
  await ok(tom, 'POST', '/api/tenant/sign', { name: 'Tom Tenant', fileId: doc1.fileId });
  let x = await me();
  assert.equal(x.next, null);
  assert.equal(x.moveInMonies.shouldPay, false, 'the landlord has not signed');
  const row = JSON.parse(d.prepare('SELECT data FROM tenancies WHERE id = ?').get(t.id).data);
  row.tenancy.stage = 7;
  d.prepare('UPDATE tenancies SET data = ? WHERE id = ?').run(JSON.stringify(row), t.id);
  x = await me();
  assert.equal(x.next.key, 'pay');
  assert.equal(x.moveInMonies.amountOutstanding, 1950);
  assert.equal(x.actions.filter(a => /Pay/.test(a.title)).length, 1);
  await ok(agent, 'PUT', `/api/tenancies/${t.id}/move-in-payment`, { received: true });
  assert.equal((await me()).next, null);
  assert.equal((await agent('PUT', `/api/tenancies/${t.id}/move-in-payment`, { received: true })).status, 409);
  const paid = async () => (await ok(agent, 'GET', `/api/rent?month=${day(10).slice(0, 7)}`)).received;
  assert.equal(await paid(), 1000);
  const due = async () => (await ok(agent, 'GET', '/api/dashboard')).requests.find(x => x.type === 'deposit')?.until;
  assert.equal(await due(), day(30));
  await ok(agent, 'PUT', `/api/tenancies/${t.id}`, { depositRegisteredDate: day(0) });
  assert.equal(await due(), undefined);
  await ok(agent, 'PUT', `/api/tenancies/${t.id}/move-in-payment`, { received: false });
  assert.equal(await paid(), 0);
});
test('emails: attachments, names and escaping', async () => {
  process.env.DATA_DIR = s.dir;
  await import('../server/records/index.js');
  const { mime } = await import('../server/email/gmail.js');
  const m = mime({
    from: 'a@x.co',
    fromName: 'A',
    to: 'b@x.co',
    subject: 'S',
    text: 't',
    html: '<p>h</p>',
    attachments: [{ fileName: "Tom's “guide”\r\nX: y.pdf", mime: 'application/pdf', content: Buffer.from('hello') }],
  });
  assert.match(m, /multipart\/mixed; boundary=(\w+)\r\n\r\n--\1\r\nContent-Type: multipart\/alternative/);
  assert(!/\r\nX: y/.test(m));
  assert.match(m, /filename\*=UTF-8''Tom%27s%20/);
  assert(m.includes(Buffer.from('hello').toString('base64')));
  assert.match(m, /--mb\w+--\r\n$/);
});
test('only admins change the standard documents; a gas meter makes the gas record needed', async () => {
  const p = await ok(agent, 'POST', '/api/admin/people', { name: 'Al Agent', email: 'al@alpha.co' }),
    al = await s.login('alpha', 'al@alpha.co', p.password);
  assert.equal((await al('POST', '/api/standard-documents', doc({ type: 'guide' }))).status, 403);
  assert.equal((await al('GET', '/api/standard-documents')).status, 200);
  await ok(agent, 'PUT', `/api/properties/${property.id}`, { detail: { propertyService: { mprn: '123' } } });
  assert.equal((await list())['gas-certificate'], 'missing');
});
test('Terms of Business are emailed to the landlord until they are signed', async () => {
  const l = (await ok(agent, 'GET', '/api/landlords')).results[0],
    x = await ok(agent, 'POST', '/api/terms', {
      landlordId: l.id,
      propertyId: property.id,
      managementFee: '10%',
      text: 'Terms',
    }),
    send = () => agent('POST', `/api/terms/${x.id}/email`);
  connect();
  assert.equal((await send()).status, 502, 'the pretend Gmail refuses');
  assert.equal((await send()).status, 503);
  await ok(as('landlord', 'lena@x.co'), 'POST', `/api/landlord/terms/${x.id}/sign`, { name: 'Lena Lord', version: 1 });
  assert.equal((await send()).status, 409);
});
