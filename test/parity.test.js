// What an agent does with one tenancy: its terms, people, offer notice, written agreement, references and guide. Emails go to a pretend Gmail that refuses.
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
const no = async (status, u, m, p, b) => {
  const r = await u(m, p, b);
  assert.equal(r.status, status, `${m} ${p}: ${r.status} ${r.text}`);
  return r.json?.error;
};
const connect = () =>
  d.exec(
    "INSERT OR REPLACE INTO gmail (id, email, token, connected_at, broken) VALUES (1, 'g@x.co', 'unreadable', '', 0)",
  ); // every email fails before it is sent
const edit = (id, fn) => {
  const t = JSON.parse(d.prepare('SELECT data FROM tenancies WHERE id = ?').get(id).data);
  fn(t);
  d.prepare('UPDATE tenancies SET data = ? WHERE id = ?').run(JSON.stringify(t), id);
};
let t, base, tom, lena, landlord;
const full = () => ok(agent, 'GET', base + '/full');

test('the terms: weekly rent counts per month, clauses and references are checked', async () => {
  landlord = await ok(agent, 'POST', '/api/landlords', { name: 'Lena Lord', email: 'lena@x.co' });
  const p = await ok(agent, 'POST', '/api/properties', {
    address: { address1: '1 High Street', city: 'Leeds', postcode: 'LS1 1AA' },
    landlordIds: [landlord.id],
  });
  t = await ok(agent, 'POST', '/api/tenancies', {
    propertyId: p.id,
    type: 'ASSURED',
    stage: 1,
    startDate: day(10),
    rentAmount: 300,
    rentFrequency: 'weekly',
    deposit: 1500,
    countersigner: 'landlord',
    specialConditions: [{ description: 'New carpets first' }],
    clauses: [{ title: 'Garden', description: 'Mow the lawn' }],
    tenants: [{ forename: 'Tom', surname: 'Tenant', email: 'tom@x.co' }],
  });
  base = `/api/tenancies/${t.id}`;
  tom = as('tenant', 'tom@x.co');
  lena = as('landlord', 'lena@x.co');
  let x = await full();
  assert.equal(x.detail.main.monthlyRentalAmount.amount, 130000);
  assert.equal(x.detail.main.rentDetails.paymentFrequency, 'weekly');
  assert.equal(x.detail.progress.landlordOffer.statusReason, 'readyToSend');
  await no(400, agent, 'PUT', base, { monthlyRent: 900 });
  await no(400, agent, 'PUT', base, { standingOrderReference: 'AAAAAA' });
  await no(400, agent, 'PUT', base, { rentDay: '32nd' });
  await no(400, agent, 'PUT', base, { clauses: 'x' });
  await no(400, agent, 'PUT', base, { type: 'X' });
  await no(400, agent, 'PUT', base, { rentAmount: 5, rentFrequency: 'toString' });
  await ok(agent, 'PUT', base, {
    rentAmount: 1000,
    rentFrequency: 'every-calendar-month',
    rentDay: '5th',
    standingOrderReference: 'HIGH ST 1',
    occupiers: ['Baby Tenant'],
  });
  x = await full();
  assert.equal(x.detail.main.rentDetails.dayOfMonth, '5th');
  assert.equal(x.detail.main.monthlyRentalAmount.amount, 100000);
  assert.deepEqual(x.detail.main.occupiers, ['Baby Tenant']);
  assert.match(x.detail.log.at(-1).eventMessage[0], /Rent changed from £1300 to £1000/);
  await ok(agent, 'PUT', base, { startDate: day(11) });
  assert.equal((await full()).detail.main.rentDetails.dayOfMonth, '5th', 'a chosen day stays');
});
test('the first payment is one period, or the shorter amount and day that were agreed', async () => {
  const p = await ok(agent, 'POST', '/api/properties', {
      address: { address1: '3 Short Road', city: 'Leeds', postcode: 'LS1 1AB' },
      landlordIds: [landlord.id],
    }),
    x = await ok(agent, 'POST', '/api/tenancies', {
      propertyId: p.id,
      stage: 1,
      startDate: day(10),
      rentAmount: 300,
      rentFrequency: 'weekly',
      deposit: 1500,
      holdingDeposit: 100,
      holdingDepositDeadline: day(20),
      tenants: [{ forename: 'Sam', surname: 'Short', email: 'sam@x.co' }],
    });
  const at = `/api/tenancies/${x.id}`,
    pay = async () => (await ok(agent, 'GET', at + '/full')).moveInPayment;
  assert.equal(x.detail.main.terms.holdingDepositDeadline, day(20));
  assert.deepEqual([(await pay()).rent, (await pay()).total], [300, 1700]);
  await ok(agent, 'PUT', at, { firstPayment: 120, firstPaymentDate: day(12) });
  assert.deepEqual([(await pay()).rent, (await pay()).total, (await pay()).dueOn], [120, 1520, day(12)]);
  await no(400, agent, 'PUT', at, { firstPaymentDate: '2027-02-31' });
  await no(400, agent, 'POST', at + '/tenants', {
    forename: 'No',
    surname: 'Refs',
    email: 'no@x.co',
    referencingRequired: false,
  });
  const n = await ok(agent, 'POST', at + '/tenants', {
    forename: 'No',
    surname: 'Refs',
    email: 'no@x.co',
    referencingRequired: false,
    address: { line1: '1 Old Street', line3: 'Leeds', postcode: 'LS2 2AA' },
  });
  await ok(agent, 'PUT', `${at}/tenants/${n.id}`, { referencingRequired: false });
  await no(400, agent, 'PUT', `${at}/tenants/${n.id}`, { referencingRequired: false, address: null });
  await ok(agent, 'DELETE', at);
});
test('tenants one by one, rent shares and who looks after it', async () => {
  const zoe = await ok(agent, 'POST', base + '/tenants', {
    forename: 'Zoe',
    surname: 'Two',
    email: 'zoe@x.co',
    title: 'Ms',
    payer: { name: 'Mum' },
  });
  assert.equal(zoe.payer.name, 'Mum');
  await no(400, agent, 'POST', base + '/tenants', { forename: 'Z', surname: 'Z', email: 'zoe@x.co' });
  await ok(agent, 'PUT', `${base}/tenants/${zoe.id}`, { phone: '0123456789', middlename: 'Ann' });
  const id = (await full()).detail.tenants[0].id;
  assert.equal((await full()).detail.tenants[1].contactDetails.fullname, 'Zoe Ann Two');
  assert.deepEqual((await full()).rentShares, { [id]: 500, [zoe.id]: 500 });
  await no(400, agent, 'PUT', base + '/rent-shares', { shares: { [id]: 1, [zoe.id]: 2 } });
  await no(400, agent, 'PUT', base + '/rent-shares', { shares: { [id]: 1000 } });
  assert.deepEqual(await ok(agent, 'PUT', base + '/rent-shares', { shares: { [id]: 700.5, [zoe.id]: 299.5 } }), {
    [id]: 700.5,
    [zoe.id]: 299.5,
  });
  await ok(agent, 'DELETE', `${base}/tenants/${zoe.id}`);
  assert.deepEqual((await full()).rentShares, { [id]: 1000 });
  await no(404, agent, 'DELETE', `${base}/tenants/${zoe.id}`);
  const { agents } = await ok(agent, 'GET', '/api/options/agents');
  await ok(agent, 'PUT', base + '/staff', { administrator: agents[0].id });
  await no(400, agent, 'PUT', base + '/staff', { administrator: 999 });
  assert.equal((await full()).detail.main.administrator.name, agents[0].label);
});
test('the offer notice reaches only its landlord, who answers it once', async () => {
  const pdf = await agent('GET', base + '/letters/offer');
  assert.equal(pdf.status, 200);
  assert.match(pdf.text, /^%PDF/);
  await no(503, agent, 'POST', base + '/offer');
  connect();
  assert.equal((await ok(agent, 'POST', base + '/offer')).results[0].status, 'failed');
  await no(404, lena, 'GET', `/api/landlord/offer/${t.id}`);
  const mail = (await full()).detail.emails.at(-1);
  assert.match(mail.text, /offer for/);
  assert.equal(mail.landlordId, landlord.id);
  edit(t.id, x => {
    x.detail.offer = { sentAt: day(0), version: 1, fileId: 0 };
  });
  assert((await ok(lena, 'GET', '/api/landlord/home')).actions.some(a => a.type === 'answerOffer'));
  await no(401, as('landlord', 'other@x.co'), 'GET', `/api/landlord/offer/${t.id}`);
  await no(409, lena, 'POST', `/api/landlord/offer/${t.id}`, { answer: 'accepted', version: 2 });
  assert.equal(
    (await ok(lena, 'POST', `/api/landlord/offer/${t.id}`, { answer: 'accepted', version: 1, note: 'Fine' })).answer,
    'accepted',
  );
  await no(409, lena, 'POST', `/api/landlord/offer/${t.id}`, { answer: 'refused', version: 1 });
  assert.equal((await full()).detail.progress.landlordOffer.status, 'complete');
});
test('references: checks, a referee form, a decision and the report', async () => {
  const id = (await full()).detail.tenants[0].id,
    at = `${base}/tenants/${id}/references`;
  await no(409, agent, 'POST', at, { result: 'passed' });
  await no(409, agent, 'POST', at + '/referee', { kind: 'landlord', email: 'old@x.co' });
  edit(t.id, x => {
    x.tenancy.stage = 3;
    x.detail.tenants[0].stage = 4;
  });
  await ok(tom, 'POST', '/api/tenant/references/files', { type: 'id', fileName: 'p.png', data: PDF });
  await ok(tom, 'POST', '/api/tenant/references', {
    dateOfBirth: '1990-02-03',
    currentAddress: '2 Low Road',
    housing: 'Renting',
    landlordName: 'Old Lord',
    landlordContact: '0123',
    employment: 'Employed',
    yearlyIncome: '40000',
    employerName: 'Acme',
    employerContact: 'hr@acme.co',
    consent: true,
    nationality: 'British',
    savings: '500',
  });
  await ok(agent, 'PUT', at + '/checks/id', { result: 'passed', note: 'Seen in person' });
  await no(404, agent, 'PUT', at + '/checks/constructor', { result: 'passed' });
  await no(400, agent, 'PUT', at + '/checks/credit', { result: 'x' });
  await ok(agent, 'POST', at + '/feed', { text: 'Called him' });
  connect();
  assert.match(await no(400, agent, 'POST', at + '/referee', { kind: 'landlord' }), /email/);
  await no(400, agent, 'POST', at + '/referee', { kind: 'landlord', email: 'tom@x.co' });
  await no(400, agent, 'POST', at + '/referee', { kind: 'toString' });
  await no(502, agent, 'POST', at + '/referee', { kind: 'landlord', email: 'old@x.co' });
  const { token } = (await full()).portal[id].references.referees.landlord,
    out = s.as('alpha.test.local'),
    form = await ok(out, 'GET', `/api/referee/${token}`);
  assert.equal(form.address, '2 Low Road');
  assert(!JSON.stringify(form).includes('40000'));
  await no(404, out, 'GET', `/api/referee/${'x'.repeat(32)}`);
  await no(404, out, 'GET', '/api/referee/%25');
  const answers = {
    name: 'Old Lord',
    lived: 'Yes',
    from: '2020-01-01',
    rent: '900',
    late: 'No',
    condition: 'Yes',
    again: 'Yes',
  };
  await no(400, out, 'POST', `/api/referee/${token}`, { ...answers, late: 'maybe' });
  await ok(out, 'POST', `/api/referee/${token}`, answers);
  await no(409, out, 'POST', `/api/referee/${token}`, answers);
  const mine = JSON.stringify(await ok(tom, 'GET', '/api/tenant/me'));
  assert(
    !mine.includes(token) && !mine.includes('Called him') && !mine.includes('Seen in person'),
    'the tenant does not see the checks',
  );
  await ok(agent, 'POST', at, { result: 'rejected' });
  await no(409, agent, 'POST', at, { result: 'passed' });
  await no(404, out, 'GET', `/api/referee/${token}`);
  await ok(agent, 'POST', at, { result: 'reopened' });
  await ok(agent, 'POST', at, { result: 'passed' });
  assert.equal((await full()).portal[id].references.checks.id.by, 'Ann Alpha');
  assert.match((await agent('GET', base + '/reference-report')).text, /^%PDF/);
  await no(404, lena, 'GET', `/api/landlord/report/${t.id}`);
  edit(t.id, x => {
    x.detail.report = { sentAt: day(0), signOff: true, version: 1 };
  });
  assert((await ok(lena, 'POST', `/api/landlord/report/${t.id}`, { version: 1 })).approvedAt);
  await no(409, lena, 'POST', `/api/landlord/report/${t.id}`, { version: 1 });
});
test('the agreement is written from the template once an admin has saved it', async () => {
  assert.match((await agent('GET', base + '/letters/agreement')).text, /^%PDF/);
  assert.match(await no(409, agent, 'POST', base + '/letters/agreement'), /template/);
  const { text } = (await ok(agent, 'GET', '/api/letter-templates')).find(x => x.kind === 'agreement');
  await no(400, agent, 'PUT', '/api/letter-templates/agreement', { text: text + '{{nope}}' });
  await no(404, agent, 'PUT', '/api/letter-templates/constructor', { text });
  await ok(agent, 'PUT', '/api/letter-templates/agreement', { text });
  await ok(agent, 'PUT', base, { stage: 5 });
  const f = await ok(agent, 'POST', base + '/letters/agreement');
  assert(f.canSign);
  assert.deepEqual((await full()).letter, { ready: true, written: true, changed: false });
  await ok(agent, 'PUT', base, { rentAmount: 1001, rentFrequency: 'every-calendar-month' });
  assert((await full()).letter.changed);
  const g = await ok(agent, 'POST', base + '/letters/agreement');
  assert.match((await tom('GET', `/api/tenant/files/${g.fileId}`)).text, /^%PDF/);
  await no(409, tom, 'POST', '/api/tenant/sign', { name: 'Tom Tenant', fileId: f.fileId });
  await ok(tom, 'POST', '/api/tenant/sign', { name: 'Tom Tenant', fileId: g.fileId });
  await no(409, agent, 'POST', base + '/letters/agreement');
  await no(409, agent, 'POST', base + '/tenants', { forename: 'A', surname: 'B', email: 'a@x.co' });
  assert.match((await agent('GET', base + '/letters/signatures')).text, /^%PDF/);
});
test('a changed guide is signed again; an email can be sent again; an offer can be cancelled', async () => {
  await no(400, agent, 'POST', base + '/guide', {});
  await ok(agent, 'POST', base + '/guide', { fileName: 'new.pdf', data: PDF });
  let me = await ok(tom, 'GET', '/api/tenant/me');
  assert.equal(me.next.key, 'guide');
  await no(409, tom, 'POST', '/api/tenant/guide', { name: 'tom tenant', fileId: me.guideToSign });
  await tom('GET', `/api/tenant/files/${me.guideToSign}`);
  await no(409, tom, 'POST', '/api/tenant/guide', { name: 'Tom Tenant', fileId: 1 });
  await ok(tom, 'POST', '/api/tenant/guide', { name: 'tom tenant', fileId: me.guideToSign });
  assert.equal((await ok(tom, 'GET', '/api/tenant/me')).next, null);
  const mail = (await full()).detail.emails[0];
  connect();
  assert.match(await no(502, agent, 'POST', `${base}/emails/${mail.id}/again`, { to: 'me' }), /could not be sent/);
  await no(404, agent, 'POST', `${base}/emails/x/again`);
  connect();
  assert.match(await no(502, agent, 'POST', base + '/cancel', { email: true }), /Nothing was cancelled/);
  await full();
  await ok(agent, 'POST', base + '/cancel', { email: false });
  await no(404, agent, 'GET', base + '/full');
});
test('an agent signs for a landlord who asked for it', async () => {
  const l = await ok(agent, 'POST', '/api/landlords', {
      name: 'Olga Owner',
      email: 'olga@x.co',
      detail: { signForLandlord: true },
    }),
    p = await ok(agent, 'POST', '/api/properties', {
      address: { address1: '9 Low Lane', city: 'York', postcode: 'YO1 1AA' },
      landlordIds: [l.id],
      detail: { soReference: 'LOW LANE 9' },
    });
  const x = await ok(agent, 'POST', '/api/tenancies', {
      propertyId: p.id,
      stage: 1,
      startDate: day(10),
      rentAmount: 900,
      countersigner: '',
      tenants: [{ forename: 'Una', surname: 'Tenant', email: 'una@x.co' }],
    }),
    at = `/api/tenancies/${x.id}`;
  assert.equal(x.detail.main.terms.countersigner, 'agent');
  assert.equal(x.detail.main.standingOrderReference, 'LOW LANE 9');
  await no(409, agent, 'POST', at + '/countersign', { name: 'Ann Alpha' });
  await ok(agent, 'PUT', at, { stage: 5 });
  const f = await ok(agent, 'POST', at + '/letters/agreement');
  await as('tenant', 'una@x.co')('GET', `/api/tenant/files/${f.fileId}`);
  await ok(as('tenant', 'una@x.co'), 'POST', '/api/tenant/sign', { name: 'Una Tenant', fileId: f.fileId });
  assert.deepEqual(
    (await ok(as('landlord', 'olga@x.co'), 'GET', '/api/landlord/home')).actions.filter(
      a => a.type === 'signTenancyAgreement',
    ),
    [],
    'the landlord is not asked to sign',
  );
  await no(400, agent, 'POST', at + '/countersign', { name: 'Someone Else', fileId: f.fileId });
  await ok(agent, 'POST', at + '/countersign', { name: 'Ann Alpha', fileId: f.fileId });
  assert.equal((await ok(agent, 'GET', at + '/full')).tenancy.stage, 7);
  const e = await ok(agent, 'POST', '/api/tenancies', {
    propertyId: p.id,
    type: 'EXTERNAL',
    stage: 6,
    startDate: day(-9),
    rentAmount: 100,
    rentFrequency: 'weekly',
    tenants: [],
  });
  assert.equal(e.tenancy.type, 'EXTERNAL');
});
test('landlord and property details are checked; money laundering results keep their history', async () => {
  const l = `/api/landlords/${landlord.id}`;
  await no(400, agent, 'PUT', l, { detail: { dateOfBirth: day(3) } });
  await ok(agent, 'PUT', l, {
    companyName: 'Lord Ltd',
    detail: {
      section48Address: { address1: '5 Law St', postcode: 'E1 1AA' },
      registrationId: 'R1',
      bankAccount: { isJointAccount: true },
    },
  });
  await no(400, agent, 'POST', l + '/aml', { status: 'fine' });
  await ok(agent, 'POST', l + '/aml', { status: 'requested' });
  await ok(agent, 'POST', l + '/aml', { status: 'satisfactory', note: 'Passport seen', date: day(0) });
  await ok(agent, 'PUT', l, { aml: null, phone: '0123' });
  const x = await ok(agent, 'GET', l);
  assert.equal(x.aml.amlCheck.status, 'satisfactory');
  assert.equal(x.detail.amlHistory.length, 2);
  assert.equal(x.detail.amlHistory[1].by, 'Ann Alpha');
  assert.equal(x.detail.section48Address.address1, '5 Law St');
  assert.equal(x.detail.bankAccount.isJointAccount, true);
  assert(!JSON.stringify(await ok(lena, 'GET', '/api/landlord/contact')).includes('Passport seen'));
  const p = `/api/properties/${x.propertyIds[0]}`;
  for (const detail of [
    { type: { type: 'castle' } },
    { listingsUrl: 'javascript:alert(1)' },
    { propertyRegistrationNumber: '123' },
    { soReference: 'AAAAAA' },
    { bathrooms: -1 },
  ])
    await no(400, agent, 'PUT', p, { detail });
  await ok(agent, 'PUT', p, {
    detail: {
      type: { type: 'flat', other: null },
      propertyRegistrationNumber: 'P-AB12-CD34',
      propertyService: { hasGas: false, gasKnown: true },
    },
  });
  assert.equal((await ok(agent, 'GET', p)).detail.propertyService.billResponsibility, 'tenant');
});
test('terms of business carry their fees, services and clauses to the landlord', async () => {
  const propertyId = (await ok(agent, 'GET', `/api/landlords/${landlord.id}`)).propertyIds[0],
    b = {
      landlordId: landlord.id,
      propertyId,
      serviceLevel: 'INTRODUCTION',
      feeFrequency: 'At each new let',
      text: 'We find tenants.',
    };
  await no(400, agent, 'POST', '/api/terms', b);
  await no(400, agent, 'POST', '/api/terms', { ...b, details: { fee: { type: 'percent', amount: 120 } } });
  await no(400, agent, 'POST', '/api/terms', { ...b, managementFee: 'None', details: { gas: 'nobody' } });
  await no(400, agent, 'POST', '/api/terms', {
    ...b,
    managementFee: 'None',
    details: { fee: { type: 'constructor', amount: 1 } },
  });
  const x = await ok(agent, 'POST', '/api/terms', {
    ...b,
    details: {
      fee: { type: 'percent', amount: 10 },
      setup: { type: 'weeks', amount: 1 },
      gas: 'agent',
      services: [{ title: 'Photos', description: 'Ten photos' }],
      clauses: [{ description: 'No smoking' }],
      junk: 1,
    },
  });
  assert.equal(x.managementFee, '10% of the rent, including VAT');
  assert.equal(x.details.junk, undefined);
  const seen = await ok(lena, 'GET', `/api/landlord/terms/${x.id}`);
  assert.equal(seen.details.services[0].description, 'Ten photos');
  assert.equal(seen.details.setup.frequency, 'One-off');
  await ok(lena, 'POST', `/api/landlord/terms/${x.id}/sign`, { name: 'Lena Lord', version: 1 });
  await no(409, agent, 'PUT', `/api/terms/${x.id}`, { details: {} });
});
test('lists are filtered, and claims keep what was paid', async () => {
  const n = async q => (await ok(agent, 'GET', `/api/${q}`)).total,
    me = (await ok(agent, 'GET', '/api/options/agents')).agents[0].id,
    all = await n('tenancies');
  assert.equal(await n('landlords?f_aml=satisfactory'), 1);
  assert.equal(
    (await n('landlords?f_aml=satisfactory,not-requested')) +
      (await n('landlords?f_aml=requested,in-progress,attention-required,expired,not-available')),
    await n('landlords'),
  );
  assert.equal(await n('tenancies?f_type=EXTERNAL'), 1);
  assert.equal((await n('tenancies?f_completed=yes')) + (await n('tenancies?f_completed=no')), all);
  assert.equal(
    await n(`tenancies?f_startFrom=${day(9)}&f_type=ASSURED`),
    await n(`tenancies?f_type=ASSURED&f_startTo=2999-01-01&f_startFrom=${day(9)}`),
  );
  assert.equal(await n('tenancies?f_addedBy=999'), 0);
  assert((await n(`tenancies?f_addedBy=${me}`)) <= all);
  assert.equal(
    (await n('properties?f_status=occupied')) +
      (await n('properties?f_status=vacant')) +
      (await n('properties?f_status=archived')),
    await n('properties'),
  );
  assert.equal(await n('properties?f_country=Wales'), 0);
  await no(400, agent, 'GET', '/api/tenancies?f_startFrom=soon');
  await no(400, agent, 'GET', '/api/tenancies?f_nope=1');
  await no(400, agent, 'GET', '/api/tenancies?f_constructor=1');
  const propertyId = (await ok(agent, 'GET', `/api/landlords/${landlord.id}`)).propertyIds[0],
    pol = await ok(agent, 'POST', '/api/policies', {
      propertyId,
      provider: 'X',
      coverStartDate: day(-30),
      coverEndDate: day(300),
    }),
    c = await ok(agent, 'POST', '/api/claims', { policyId: pol.id, amount: 900 });
  assert.equal(c.status, 'Review pending');
  await no(400, agent, 'PUT', `/api/claims/${c.id}`, { status: 'Under review' });
  await no(400, agent, 'PUT', `/api/claims/${c.id}`, { paid: 'x' });
  await ok(agent, 'PUT', `/api/claims/${c.id}`, { status: 'In mediation', paid: '250', paidDate: day(-1) });
  const { openClaims } = await ok(agent, 'GET', '/api/rent-protection/summary');
  assert.equal(openClaims.mediation, 1);
  assert.equal(openClaims.schedule, 1);
  assert.equal(await n('claims?f_status=In%20mediation&f_schedule=Missing'), 1);
  assert.match((await agent('GET', '/api/export/claims.csv')).text, /In mediation","?.*250/);
});
test('references outside a tenancy: checks set the status, a decision closes them', async () => {
  const propertyId = (await ok(agent, 'GET', `/api/landlords/${landlord.id}`)).propertyIds[0],
    r = await ok(agent, 'POST', '/api/referencing', {
      propertyId,
      tenancyType: 'ASSURED',
      applicants: [{ fullName: 'Pat One' }, { fullName: 'Sam Two' }],
    }),
    at = `/api/referencing/${r.id}/applicants/${r.applicants[1].id}`;
  assert.notEqual(r.applicants[0].id, r.applicants[1].id);
  await no(400, agent, 'PUT', at + '/checks/id', { result: 'Great' });
  await no(404, agent, 'PUT', at + '/checks/constructor', { result: 'Pass' });
  await no(404, agent, 'PUT', `/api/referencing/${r.id}/applicants/x`, { fullName: 'X' });
  for (const k of ['id', 'credit', 'residential']) await ok(agent, 'PUT', `${at}/checks/${k}`, { result: 'Pass' });
  let x = await ok(agent, 'GET', `/api/referencing/${r.id}`);
  assert.equal(x.applicants[1].outcome, 'In Review');
  assert.equal(x.applicants[0].outcome, 'Pending Submission');
  x = await ok(agent, 'PUT', `${at}/checks/income`, { result: 'Pass', note: 'Payslips' });
  assert.equal(x.applicants[1].outcome, 'Pass');
  await ok(agent, 'POST', at + '/feed', { text: 'Called' });
  assert.equal((await ok(agent, 'GET', `/api/referencing/${r.id}`)).applicants[1].feed.at(-1).by, 'Ann Alpha');
  await no(400, agent, 'PUT', at, { fullName: 'Sam', guarantorEmail: 'g@x.co' });
  x = await ok(agent, 'PUT', at, { fullName: 'Sam Three', guarantorName: 'Gus' });
  assert.equal(x.applicants[1].guarantors[0].fullName, 'Gus');
  await ok(agent, 'PUT', `/api/referencing/${r.id}`, { outcome: 'accepted' });
  await no(409, agent, 'PUT', at + '/checks/id', { result: 'Fail' });
  await no(403, lena, 'PUT', at + '/checks/id', { result: 'Fail' });
});
test('the tenant application asks everything, and documents have to be opened first', async () => {
  const lena = await ok(agent, 'POST', '/api/landlords', { name: 'Pia Portal', email: 'pia@x.co' }),
    home = await ok(agent, 'POST', '/api/properties', {
      address: { address1: '9 Portal Road', city: 'Leeds', postcode: 'LS9 9AA' },
      landlordIds: [lena.id],
      serviceLevel: 'LET',
    });
  const t = await ok(agent, 'POST', '/api/tenancies', {
      propertyId: home.id,
      type: 'ASSURED',
      stage: 1,
      startDate: day(20),
      monthlyRent: 900,
      deposit: 900,
      tenants: [{ forename: 'Pat', surname: 'Portal', email: 'pat@x.co', phone: '0123456789' }],
    }),
    pat = as('tenant', 'pat@x.co'),
    put = (k, v) => pat('PUT', `/api/tenant/application/${k}`, v);
  const file = await ok(agent, 'POST', `/api/tenancies/${t.id}/documents`, {
      type: 'terms',
      fileName: 'terms.pdf',
      data: PDF,
    }),
    who = { firstName: 'Pat', lastName: 'Portal', phoneNumber: '0123456789' };
  for (const b of [who, { ...who, confirmed: true }, { ...who, electronicDocuments: true }])
    assert.equal((await put('yourDetails', b)).status, 400);
  assert.equal((await put('yourDetails', { ...who, confirmed: true, electronicDocuments: true })).status, 200);
  assert.equal((await put('tenancyDocuments', { reviewed: true })).status, 409);
  await pat('GET', `/api/tenant/files/${file.fileId}`);
  assert.equal((await put('tenancyDocuments', { reviewed: true })).status, 200);
  const about = {
    isStudent: false,
    firstTimeRenting: true,
    propertyType: 'Flat',
    aboveGroundFloor: true,
    bedrooms: 3,
    occupants: 3,
    households: 2,
    utilitiesHelp: 'unsure',
  };
  for (const b of [
    { isStudent: undefined },
    { propertyType: 'Castle' },
    { aboveGroundFloor: undefined },
    { bedrooms: '' },
    { occupants: 0 },
    { households: 4 },
    { utilitiesHelp: true },
  ])
    assert.equal((await put('metadata', { ...about, ...b })).status, 400, JSON.stringify(b));
  assert.deepEqual((await put('metadata', about)).json.state.application.metadata, about);
  assert.equal(
    Object.values((await ok(agent, 'GET', `/api/tenancies/${t.id}/full`)).portal)[0].application.metadata.households,
    2,
  );
  // the move-in checklist
  assert.equal((await pat('PUT', '/api/tenant/move-in-tasks/pets', { done: true })).status, 404);
  assert.equal((await pat('PUT', '/api/tenant/move-in-tasks/broadband', {})).status, 400);
  await ok(pat, 'PUT', '/api/tenant/move-in-tasks/prepare', { done: true });
  assert.deepEqual((await ok(pat, 'PUT', '/api/tenant/move-in-tasks/broadband', { done: true })).state.moveInTasks, [
    'broadband',
    'prepare',
  ]);
  assert.deepEqual((await ok(pat, 'PUT', '/api/tenant/move-in-tasks/prepare', { done: false })).state.moveInTasks, [
    'broadband',
  ]);
});
test('a landlord sees the offer with the tenancy, and adds a move out only for a home they manage', async () => {
  const pia = await ok(agent, 'POST', '/api/landlords', { name: 'Mo Mover', email: 'mo@x.co' }),
    home = await ok(agent, 'POST', '/api/properties', {
      address: { address1: '10 Portal Road', city: 'Leeds', postcode: 'LS9 9AB' },
      landlordIds: [pia.id],
      serviceLevel: 'LET',
    }),
    mo = as('landlord', 'mo@x.co'),
    at = `/api/landlord/property/${home.id}`;
  const t = await ok(agent, 'POST', '/api/tenancies', {
      propertyId: home.id,
      type: 'ASSURED',
      stage: 6,
      startDate: day(-30),
      monthlyRent: 900,
      deposit: 0,
      tenants: [{ forename: 'Max', surname: 'Mover', email: 'max@x.co', phone: '0123456789' }],
    }),
    out = { tenancyId: t.id, moveDate: day(10), suppliers: 'landlord' };
  edit(t.id, x => {
    x.detail.offer = { sentAt: '2026-12-01T10:00:00Z', version: 1, fileId: 1 };
  });
  let p = await ok(mo, 'GET', at);
  assert.deepEqual(
    p.tenancies[0].documents.map(d => [d.type, d.status]),
    [['offerNotice', 'sent']],
  );
  assert.deepEqual(
    p.moves.canMoveOut.map(x => x.id),
    [t.id],
  );
  for (const b of [
    { moveDate: '' },
    { moveDate: 'soon' },
    { moveDate: day(-40) },
    { moveDate: day(500) },
    { suppliers: 'x' },
  ])
    await no(400, mo, 'POST', at + '/move-out', { ...out, ...b });
  await no(409, mo, 'POST', at + '/move-out', { ...out, tenancyId: 999999 });
  await no(404, as('landlord', 'lena@x.co'), 'POST', at + '/move-out', out);
  for (const change of [
    { serviceLevel: 'MANAGED_AND_RENT_COLLECTION' },
    { serviceLevel: 'LET', detail: { isHmo: true } },
  ]) {
    await ok(agent, 'PUT', `/api/properties/${home.id}`, change);
    await no(409, mo, 'POST', at + '/move-out', out);
  }
  await ok(agent, 'PUT', `/api/properties/${home.id}`, { detail: { isHmo: false } });
  await ok(mo, 'POST', at + '/move-out', out);
  p = await ok(mo, 'GET', at);
  assert.deepEqual(p.moves.canMoveOut, []);
  await no(409, mo, 'POST', at + '/move-out', out);
  const move = (await ok(agent, 'GET', `/api/properties/${home.id}/full`)).moves.find(m => m.type === 'move-out');
  assert.equal(move.moveDate, day(10));
  assert.equal(move.suppliersToldBy, 'landlord');
  assert.equal(move.createdBy, 'Mo Mover');
});
