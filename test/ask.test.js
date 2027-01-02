// Ask SmartProp against a pretend AI service: what it is told, what it may look up, and what the agent gets back.
import { after, before, test } from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let s,
  ai,
  agent,
  seen = [],
  replies = [],
  t;
const say = content => ({ role: 'assistant', content }),
  use = (name, args) => ({
    role: 'assistant',
    content: null,
    tool_calls: [
      {
        id: 'c1',
        type: 'function',
        function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
      },
    ],
  });
const ask = (content, u = agent) => u('POST', '/api/ask', { messages: [{ role: 'user', content }] }),
  result = () => JSON.parse(seen.at(-1).messages.at(-1).content);
before(async () => {
  ai = http.createServer((req, res) => {
    let b = '';
    req.on('data', x => {
      b += x;
    });
    req.on('end', () => {
      seen.push({ ...JSON.parse(b), key: req.headers.authorization });
      const m = replies.shift();
      res.statusCode = m ? 200 : 500;
      res.end(m ? JSON.stringify({ choices: [{ message: m }] }) : 'secret details');
    });
  });
  await new Promise(r => ai.listen(0, '127.0.0.1', r));
  s = await startServer({
    AI_BASE_URL: `http://127.0.0.1:${ai.address().port}/v1/`,
    AI_API_KEY: 'test-key',
    AI_MODEL: 'test-model',
  });
  agent = await s.login('alpha', 'ann@alpha.co', 'alpha-password');
  const l = (await agent('POST', '/api/landlords', { name: 'Lena Lord', email: 'lena@x.co', phone: '0777' })).json,
    p = (
      await agent('POST', '/api/properties', {
        address: { address1: '1 High Street', city: 'Leeds', postcode: 'LS1 1AA' },
        landlordIds: [l.id],
      })
    ).json;
  t = (
    await agent('POST', '/api/tenancies', {
      propertyId: p.id,
      stage: 1,
      startDate: '2027-03-01',
      rentAmount: 900,
      tenants: [{ forename: 'Tom', surname: 'Tenant', email: 'tom@x.co' }],
    })
  ).json;
});
after(() => {
  ai.close();
  return s.stop();
});

test('it looks records up without sending who they are about, and the names come back as links', async () => {
  replies = [
    use('find_records', { type: 'tenancies', search: 'high street', filters: { completed: 'no' } }),
    say(`It starts soon: [[tenancy:${t.id}]] and [[tenancy:999]].`),
  ];
  const r = await ask('Which tenancy is on High Street?');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.refs, {
    [`tenancy:${t.id}`]: { label: 'Tom Tenant at 1 High Street, LS1 1AA', page: `tenancy/${t.id}/overview` },
  });
  const found = result();
  assert.equal(found.total, 1);
  assert.equal(found.records[0].monthlyRent, 900);
  assert.equal(found.records[0].ref, `[[tenancy:${t.id}]]`);
  assert.equal(seen.at(-1).key, 'Bearer test-key');
  for (const type of [
    'properties',
    'landlords',
    'certificates',
    'applications',
    'claims',
    'policies',
    'terms',
    'moves',
  ]) {
    replies = [use('find_records', { type }), say('ok')];
    assert.equal((await ask('x')).status, 200);
    assert(!result().error, type);
  }
  for (const [name, args] of [
    ['overview', {}],
    ['rent_month', { month: '2027-03' }],
    ['get_record', { ref: `tenancy:${t.id}` }],
  ]) {
    replies = [use(name, args), say('ok')];
    await ask('x');
    assert(!result().error, name);
  }
  const sent = JSON.stringify(seen.map(x => x.messages.filter(m => m.role === 'tool')));
  for (const w of ['Tom', 'Lena', 'High Street', 'LS1', 'x.co', '0777']) assert(!sent.includes(w), `${w} was sent`);
});
test('wrong look-ups are answered with an error, never with data or a crash', async () => {
  for (const [name, args] of [
    ['find_records', { type: 'agents' }],
    ['find_records', { type: 'constructor' }],
    ['find_records', { type: 'tenancies', filters: { nope: '1' } }],
    ['get_record', { ref: 'constructor:1' }],
    ['get_record', { ref: 'tenancy:999' }],
    ['toString', {}],
    ['overview', '{broken'],
    ['rent_month', {}],
  ]) {
    replies = [use(name, args), say('ok')];
    assert.equal((await ask('x')).status, 200);
    assert(result().error, `${name} ${JSON.stringify(args)}`);
  }
});
test('only agents can ask, failures stay plain, and there is a limit', async () => {
  assert.equal((await ask('x', s.as('alpha.test.local'))).status, 401);
  for (const messages of [
    [],
    'x',
    [{ role: 'system', content: 'x' }],
    [{ role: 'user', content: ' ' }],
    [{ role: 'user', content: 'x'.repeat(2001) }],
  ])
    assert.equal((await agent('POST', '/api/ask', { messages })).status, 400);
  replies = [];
  const r = await ask('x');
  assert.equal(r.status, 502);
  assert(!r.text.includes('secret'));
  replies = Array(6).fill(use('overview', {}));
  assert.equal((await ask('x')).status, 502);
  assert.equal(seen.at(-1).tools, undefined, 'the last round has no tools');
  replies = Array(40).fill(say('ok'));
  let last;
  for (let i = 0; i < 31 && last !== 429; i++) last = (await ask('x')).status;
  assert.equal(last, 429);
});
