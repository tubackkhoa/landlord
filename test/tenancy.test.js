// The life of a tenancy across the three portals, and the rules around it. Tenants and landlords get a session straight from the database.
import { after, before, test } from 'node:test';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let s, agent;
before(async () => {
  s = await startServer();
  agent = await s.login('alpha', 'ann@alpha.co', 'alpha-password');
});
after(() => s.stop());
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10),
  PDF = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 test').toString('base64');
const database = () => new DatabaseSync(path.join(s.dir, 'agencies', '1.db'));
const as = (role, email) => {
  const token = crypto.randomUUID(),
    d = database();
  d.prepare('INSERT INTO sessions (token, role, email, provider, expires_at) VALUES (?, ?, ?, ?, ?)').run(
    crypto.createHash('sha256').update(token).digest('hex'),
    role,
    email,
    'test',
    Date.now() + 1e6,
  );
  d.close();
  return s.as('alpha.test.local', 'gl_session=' + token);
};
const ok = async (u, m, p, b) => {
  const r = await u(m, p, b);
  assert(r.status < 300, `${m} ${p}: ${r.status} ${r.text}`);
  return r.json;
};
let n = 0;

async function setup(tenancy = {}) {
  const k = ++n,
    landlord = await ok(agent, 'POST', '/api/landlords', { name: 'Lena  Lord' + k, email: `lord${k}@x.co` });
  const property = await ok(agent, 'POST', '/api/properties', {
    address: { address1: `${k} High Street`, city: 'Leeds', postcode: 'LS1 1AA' },
    landlordIds: [landlord.id],
  });
  const t = await ok(agent, 'POST', '/api/tenancies', {
    propertyId: property.id,
    type: 'ASSURED',
    stage: 2,
    startDate: day(-1),
    monthlyRent: 1000,
    deposit: 1150,
    tenants: [{ forename: 'Tom', surname: 'Tenant' + k, email: `tom${k}@x.co`, phone: '0123456789' }],
    ...tenancy,
  });
  return {
    landlord,
    property,
    t,
    asLandlord: as('landlord', `lord${k}@x.co`),
    asTenant: as('tenant', `tom${k}@x.co`),
    k,
  };
}
const full = t => ok(agent, 'GET', `/api/tenancies/${t.id}/full`);

test('from sign up to a complete tenancy', async () => {
  const { t, property, asTenant, asLandlord, k } = await setup();
  let me = await ok(asTenant, 'GET', '/api/tenant/me');
  assert.deepEqual(me.steps, ['yourDetails', 'metadata', 'marketingPreferences']);
  assert(me.actions.some(a => /application/.test(a.title)));
  await ok(asTenant, 'PUT', '/api/tenant/application/yourDetails', {
    confirmed: true,
    electronicDocuments: true,
    firstName: 'Tom',
    lastName: 'T',
    phoneNumber: '0123456789',
  });
  await ok(asTenant, 'PUT', '/api/tenant/application/metadata', {
    isStudent: true,
    firstTimeRenting: false,
    propertyType: 'Terraced house',
    bedrooms: 2,
    occupants: 2,
    households: 1,
    utilitiesHelp: 'no',
  });
  assert.equal((await full(t)).tenancy.stage, 2);
  await ok(asTenant, 'PUT', '/api/tenant/application/marketingPreferences', { email: false });
  let f = await full(t);
  assert.equal(f.tenancy.stage, 3, 'everyone finished, so referencing starts');
  assert.equal(f.detail.progress.tenantSignUp.status, 'complete');
  assert.equal(Object.values(f.portal)[0].application.metadata.isStudent, true);
  await ok(agent, 'PUT', `/api/tenancies/${t.id}`, { stage: 5 });
  // nothing to sign until the agreement is there
  assert.equal((await asTenant('POST', '/api/tenant/sign', { name: 'Tom Tenant' + k })).status, 409);
  assert.equal((await ok(asLandlord, 'GET', '/api/landlord/home')).actions.length, 0);
  assert.equal((await ok(asLandlord, 'GET', `/api/landlord/tenancy/${t.id}`)).waitingForAgreement, true);
  const doc = await ok(agent, 'POST', `/api/tenancies/${t.id}/documents`, {
    type: 'agreement',
    fileName: 'agreement.pdf',
    data: PDF,
  });
  me = await ok(asTenant, 'GET', '/api/tenant/me');
  assert.equal(me.canSign, true);
  assert.equal((await asTenant('GET', me.documents[0].url)).status, 200);
  assert.equal((await asLandlord('GET', `/api/landlord/files/${doc.fileId}`)).status, 200);
  assert.equal((await asTenant('POST', '/api/tenant/sign', { name: 'Someone Else', fileId: doc.fileId })).status, 400);
  assert.equal((await asTenant('POST', '/api/tenant/sign', { name: 'Tom Tenant' + k, fileId: 999 })).status, 409);
  await ok(asTenant, 'POST', '/api/tenant/sign', { name: ' tom  tenant' + k, fileId: doc.fileId });
  assert.equal((await full(t)).tenancy.stage, 5);
  assert.equal(
    (await agent('DELETE', `/api/tenancies/${t.id}/documents/${doc.fileId}`)).status,
    409,
    'a signed agreement stays',
  );
  assert.equal(
    (await agent('POST', `/api/tenancies/${t.id}/documents`, { type: 'agreement', fileName: 'b.pdf', data: PDF }))
      .status,
    409,
  );
  assert.equal((await ok(asLandlord, 'GET', '/api/landlord/home')).actions[0].type, 'signTenancyAgreement');
  await ok(asLandlord, 'POST', `/api/landlord/tenancy/${t.id}/sign`, { name: 'Lena Lord' + k, fileId: doc.fileId });
  assert.equal((await full(t)).tenancy.stage, 7, 'everyone signed');
  assert(!(await ok(agent, 'GET', `/api/properties/${property.id}`)).currentTenancies.length);
  await ok(agent, 'PUT', `/api/tenancies/${t.id}`, { stage: 6 });
  f = await full(t);
  assert.equal(f.moves[0].type, 'move-in');
  assert(f.detail.tenants[0].signedAt);
  assert.deepEqual((await ok(agent, 'GET', `/api/properties/${property.id}`)).currentTenancies, [t.id]);
});
test('going back a stage clears the signatures, and people can sign again', async () => {
  const { t, asTenant, asLandlord, k } = await setup({ stage: 5 }),
    add = () =>
      ok(agent, 'POST', `/api/tenancies/${t.id}/documents`, { type: 'agreement', fileName: 'a.pdf', data: PDF }),
    a = await add();
  await ok(asLandlord, 'POST', `/api/landlord/tenancy/${t.id}/sign`, { name: 'Lena Lord' + k, fileId: a.fileId });
  await ok(agent, 'PUT', `/api/tenancies/${t.id}`, { stage: 3 });
  const b = await add();
  await ok(agent, 'PUT', `/api/tenancies/${t.id}`, { stage: 5 });
  assert.equal(
    (await asLandlord('POST', `/api/landlord/tenancy/${t.id}/sign`, { name: 'Lena Lord' + k, fileId: a.fileId }))
      .status,
    409,
    'the old agreement',
  );
  await ok(asLandlord, 'POST', `/api/landlord/tenancy/${t.id}/sign`, { name: 'Lena Lord' + k, fileId: b.fileId });
  assert.equal(
    (await asTenant('POST', '/api/tenant/sign', { name: 'Tom Tenant' + k, fileId: b.fileId })).status,
    409,
    'not opened yet',
  );
  await asTenant('GET', `/api/tenant/files/${b.fileId}`);
  await ok(asTenant, 'POST', '/api/tenant/sign', { name: 'Tom Tenant' + k, fileId: b.fileId });
  assert.equal((await full(t)).tenancy.stage, 7);
});
test('occupied follows the dates, without anyone saving the tenancy', async () => {
  const { t, property } = await setup({ stage: 6, startDate: day(5) }),
    current = async () => (await ok(agent, 'GET', `/api/properties/${property.id}`)).currentTenancies.length,
    inView = async v => (await ok(agent, 'GET', `/api/tenancies?view=${v}&limit=100`)).results.some(x => x.id === t.id);
  assert.equal(await current(), 0, 'not started');
  assert.equal(await inView('current'), false);
  const age = (start, end) => {
    const d = database(),
      x = JSON.parse(d.prepare('SELECT data FROM tenancies WHERE id = ?').get(t.id).data);
    Object.assign(x.tenancy, { startDate: start, tenancyEndDate: end });
    d.prepare('UPDATE tenancies SET data = ? WHERE id = ?').run(JSON.stringify(x), t.id);
    d.close();
  };
  age(day(-10), day(10));
  assert.equal(await current(), 1);
  assert.equal(await inView('current'), true);
  assert.equal(await inView('ending'), true);
  age(day(-10), day(-1));
  assert.equal(await current(), 0);
  assert.equal(await inView('current'), false);
  assert.equal((await agent('GET', '/api/tenancies?view=nope')).status, 400);
});
test('guarantor and deletion requests reach the agent', async () => {
  await setup();
  n--;
  /* the same person again */ const { t, asTenant } = await setup({
      tenants: [{ forename: 'Tom', surname: 'Tenant' + (n + 1), email: `tom${n + 1}@x.co`, needsGuarantor: true }],
    }),
    tid = t.detail.tenants[0].id;
  await ok(asTenant, 'POST', '/api/tenant/guarantor', {
    firstName: 'Gail',
    lastName: 'Guard',
    email: 'gail@x.co',
    phone: '0123456789',
  });
  await ok(asTenant, 'POST', '/api/tenant/delete-request');
  assert.deepEqual(
    (await ok(agent, 'GET', '/api/dashboard')).requests.map(r => r.type).sort(),
    ['deletion', 'guarantor'],
    'one deletion request, although this person has two tenancies',
  );
  await ok(agent, 'POST', `/api/tenancies/${t.id}/tenants/${tid}/guarantor`, { accept: true });
  await ok(agent, 'DELETE', `/api/tenancies/${t.id}/tenants/${tid}/deletion-request`);
  const me = await ok(asTenant, 'GET', '/api/tenant/me');
  assert.equal(me.tenant.guarantorName, 'Gail Guard');
  assert.equal(me.state.guarantor, null);
  assert.equal(me.state.deleteRequestedAt, null);
  await ok(agent, 'PUT', `/api/tenancies/${t.id}`, { monthlyRent: 900 });
  assert.equal((await full(t)).detail.tenants[0].guarantor.name, 'Gail Guard');
  assert.equal((await agent('POST', `/api/tenancies/${t.id}/tenants/${tid}/guarantor`, { accept: true })).status, 404);
});
test('landlords: certificates are stored, insurance is visible, terms are signed', async () => {
  const { landlord, property, asLandlord, k } = await setup(),
    other = await setup(),
    url = `/api/landlord/property/${property.id}`,
    cert = async () => await ok(agent, 'GET', `/api/properties/${property.id}/full`);
  assert.equal(
    (await asLandlord('POST', `${url}/safety/epc`, { fileName: 'epc.pdf', expiresAt: day(100) })).status,
    400,
    'needs the file',
  );
  let d = await ok(asLandlord, 'POST', `${url}/safety/epc`, { fileName: 'epc.pdf', expiresAt: day(100), data: PDF });
  assert.equal(d.canEdit, true);
  assert.equal((await asLandlord('GET', d.fileUrl)).status, 200);
  assert.equal((await other.asLandlord('GET', d.fileUrl)).status, 404, 'another landlord');
  let p = await cert();
  assert.equal(p.detail.files.length, 1);
  assert.equal((await agent('GET', p.detail.files[0].fileUrl)).status, 200);
  await ok(asLandlord, 'POST', `${url}/safety/epc`, { fileName: 'new.pdf', expiresAt: day(200), data: PDF });
  assert.equal((await cert()).detail.files.length, 1, 'replaced');
  d = await ok(asLandlord, 'DELETE', `${url}/safety/epc`);
  assert.equal(d.status, 'missing');
  assert.equal((await cert()).detail.files.length, 0);
  await ok(asLandlord, 'PUT', `${url}/insurance`, { insuranceInPlace: true, expiryDate: day(50) });
  assert.equal((await cert()).insurance.expiryDate, day(50));
  const terms = { landlordId: landlord.id, propertyId: property.id, managementFee: '10%', text: 'We manage it.' };
  assert.equal((await agent('POST', '/api/terms', { ...terms, propertyId: other.property.id })).status, 400);
  const x = await ok(agent, 'POST', '/api/terms', { ...terms, status: 'signed' });
  assert.equal(x.status, 'sent');
  assert.equal((await ok(agent, 'GET', '/api/dashboard')).unsignedTerms, 1);
  assert.equal((await other.asLandlord('GET', `/api/landlord/terms/${x.id}`)).status, 404);
  await ok(agent, 'PUT', `/api/terms/${x.id}`, { managementFee: '12%' });
  assert.equal(
    (await asLandlord('POST', `/api/landlord/terms/${x.id}/sign`, { name: 'Lena Lord' + k, version: x.version }))
      .status,
    409,
    'changed since',
  );
  await ok(asLandlord, 'POST', `/api/landlord/terms/${x.id}/sign`, { name: 'Lena Lord' + k, version: x.version + 1 });
  assert.equal((await agent('PUT', `/api/terms/${x.id}`, { managementFee: '1%' })).status, 409);
});
test('rent: payments per month, and a rent review', async () => {
  const { t } = await setup({ stage: 6, startDate: '2026-01-31' }),
    row = async () => (await ok(agent, 'GET', '/api/rent?month=2026-02')).rows.find(r => r.id === t.id);
  let r = await row();
  assert.equal(r.due, '2026-02-28');
  assert.equal(r.paid, 0);
  await ok(agent, 'POST', '/api/rent_payments', {
    tenancyId: t.id,
    month: '2026-02',
    date: '2026-02-27',
    amount: 400.5,
  });
  assert.equal((await row()).status, 'part');
  await ok(agent, 'POST', '/api/rent_payments', {
    tenancyId: t.id,
    month: '2026-02',
    date: '2026-02-28',
    amount: '599.5',
  });
  assert.equal((await row()).status, 'paid');
  for (const b of [{ amount: 0 }, { month: '2026-13' }, { date: 'x' }, { tenancyId: 1e9 }])
    assert.equal(
      (
        await agent('POST', '/api/rent_payments', {
          tenancyId: t.id,
          month: '2026-02',
          date: '2026-02-27',
          amount: 1,
          ...b,
        })
      ).status,
      400,
      JSON.stringify(b),
    );
  const url = `/api/tenancies/${t.id}/rent-review`;
  assert.equal(
    (await agent('PUT', url, { rent: 1100, effectiveDate: day(9), servedOn: day(-70) })).status,
    400,
    'not in the first year',
  );
  await ok(agent, 'PUT', `/api/tenancies/${t.id}`, { startDate: '2024-01-31' });
  await ok(agent, 'PUT', url, { rent: 1100, effectiveDate: day(9), servedOn: day(-70) });
  assert.equal((await agent('POST', url + '/apply')).status, 409, 'not yet');
  assert.equal(
    (await agent('PUT', url, { rent: 1100, effectiveDate: day(9), servedOn: day(0) })).status,
    400,
    'too short notice',
  );
  await ok(agent, 'PUT', url, { rent: 1100, effectiveDate: day(0), servedOn: day(-70) });
  await ok(agent, 'POST', url + '/apply');
  r = await full(t);
  assert.equal(r.detail.main.monthlyRentalAmount.amount, 110000);
  assert.equal(r.detail['rent-review'].rentReviews[0].previousRent, 1000);
  assert.equal(r.detail['rent-review'].currentRentReview, null);
});
test('the application form', async () => {
  const { property } = await setup(),
    a = await ok(agent, 'POST', '/api/applications', {
      propertyId: property.id,
      applicantName: 'Ada App',
      applicantEmail: 'ada@x.co',
    }),
    { link } = await ok(agent, 'POST', `/api/applications/${a.id}/send`, {}),
    api = `/api/apply/${link.split('/').pop()}`,
    anyone = s.as('alpha.test.local');
  assert.deepEqual(Object.keys(await ok(anyone, 'GET', api)).sort(), [
    'address',
    'complete',
    'email',
    'employment',
    'name',
    'phone',
  ]);
  assert.equal((await s.req('beta.test.local', 'GET', api)).status, 404);
  assert.equal((await anyone('GET', '/api/apply/' + 'x'.repeat(32))).status, 404);
  const b = {
    name: 'Ada App',
    phone: '0123456789',
    currentAddress: '1 Old Road',
    moveInDate: day(30),
    people: '2',
    employment: 'Employed',
    yearlyIncome: 30000,
  };
  for (const x of [{ people: 'two' }, { employment: 'x' }, { phone: '1' }, { name: '' }])
    assert.equal((await anyone('POST', api, { ...b, ...x })).status, 400, JSON.stringify(x));
  await ok(anyone, 'POST', api, b);
  assert.equal((await anyone('POST', api, b)).status, 409, 'once');
  assert.equal((await ok(agent, 'GET', `/api/applications/${a.id}`)).answers.people, 2);
});
test('rent protection products and policies', async () => {
  const { property, t } = await setup({ stage: 6 }),
    p = await ok(agent, 'POST', '/api/rent-protection/products', {
      productCode: 'Gold',
      provider: 'P',
      months: 6,
      rentTo: 2000,
      fee: 100,
      paymentPlan: 'One-off',
    });
  assert.equal((await ok(agent, 'PUT', `/api/rent-protection/products/${p.id}`, { price: 150 })).price.amount, 15000);
  assert.equal((await agent('PUT', `/api/rent-protection/products/${p.id}`, { fee: 'x' })).status, 400);
  const x = await ok(agent, 'POST', '/api/policies', {
    propertyId: property.id,
    coverStartDate: day(-1),
    coverEndDate: day(1),
    policyStatus: 'approved',
  });
  assert.equal(x.uniqueReferenceNumber, `RPI${x.id}`);
  assert.equal((await full(t)).covered, true);
  assert((await ok(agent, 'GET', '/api/rent-protection/summary')).coverage > 0);
  await ok(agent, 'PUT', `/api/policies/${x.id}`, { coverStartDate: day(-9), coverEndDate: day(-1) });
  assert.equal((await ok(agent, 'GET', `/api/policies/${x.id}`)).policyStatus, 'expired');
  assert.equal((await full(t)).covered, false);
  await ok(agent, 'DELETE', `/api/rent-protection/products/${p.id}`);
});
test('search finds values, not field names', async () => {
  const total = async (r, q) => (await ok(agent, 'GET', `/api/${r}?q=${encodeURIComponent(q)}`)).total;
  assert.equal(await total('landlords', 'propertyIds'), 0);
  assert.equal(await total('landlords', '%'), 0);
  assert.equal(await total('landlords', 'LORD1@x.co'), 1);
  assert.equal((await total('properties', '1 high, leeds LS1')) > 0, true);
  assert.equal(await total('tenancies', 'tom1@x.co'), 1);
});
test('wrong types are refused politely, and company details need an admin', async () => {
  for (const [p, b] of [
    ['landlords', { name: {}, email: 'a@b.co' }],
    ['landlords', { name: 'A', email: 'a@b.co', address: 'x' }],
    ['properties', { address: 5 }],
    ['tenancies', { propertyId: 1, startDate: 5 }],
    ['tenancies', { propertyId: 1, startDate: '2026-02-31', monthlyRent: 1 }],
    ['tenancies', { propertyId: 1, startDate: day(0), monthlyRent: 1, tenants: [null] }],
    ['policies', { propertyId: 1, coverStartDate: {}, coverEndDate: 1 }],
    ['applications', { applicantName: [], applicantEmail: 1 }],
  ]) {
    const r = await agent('POST', '/api/' + p, b);
    assert.equal(r.status, 400, `${p} ${JSON.stringify(b)}: ${r.status} ${r.text}`);
  }
  assert.equal((await ok(agent, 'POST', '/api/landlords', { name: 123, email: 'num@x.co' })).name, '123');
  await ok(agent, 'PUT', '/api/kv/company', { phone: '020 1', bankAccount: { accountNumber: '12345678' } });
  for (const b of [{ email: 'nope' }, { name: ' ' }, { name: 5 }, { address: 'x' }])
    assert.equal((await agent('PUT', '/api/kv/company', b)).status, 400, JSON.stringify(b));
  const made = await ok(agent, 'POST', '/api/admin/people', {
      name: 'Pat Plain',
      email: 'pat@alpha.co',
      level: 'agent',
    }),
    pat = await s.login('alpha', 'pat@alpha.co', made.password);
  assert.equal((await pat('PUT', '/api/kv/company', { bankAccount: { accountNumber: '1' } })).status, 403);
  assert.equal((await pat('GET', '/api/kv/id_seq')).status, 404);
  assert((await ok(agent, 'GET', '/api/admin/log')).some(x => /bank account/.test(x.action)));
});
