// The services that need a contract with another company, played with example data so an agency can walk through the whole flow.
// Off until an admin switches it on. Results are kept apart from the tenancy (kv test_services:<tenancy id>): nothing else reads
// them, tenants and landlords never see them, and no name or address leaves this server.
// When there is a real provider, it gets its own line in payments/connections.js and its result goes on the tenancy itself.
import { log } from '../core/audit.js';
import { repo } from '../core/db.js';
import { today } from '../core/format.js';
import { fail, tx } from '../core/http.js';
import { tenancyOf } from './find.js';
import { monthlyRent } from './rent.js';

const pounds = n => `£${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
  round = n => Math.round(n / 5) * 5;
const plus = days => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10).split('-').reverse().join('/');
const names = t => (t.detail?.tenants || []).map(x => x.contactDetails?.fullname || 'Tenant');
const each = (t, f) => names(t).map((n, i) => `${n}: ${f(i)}`); // with a problem, it is the first tenant who has it

// [key, name, what a real provider would do, needs, result(t, bad)] in the order of a tenancy
const SERVICES = [
  [
    'identity',
    'Identity and right to rent',
    'Checks the ID document and the right to rent.',
    'An identity check company',
    (t, bad) =>
      each(t, i =>
        bad && !i
          ? 'the photo does not match the document. Ask for it again'
          : 'identity confirmed, right to rent without a time limit',
      ),
  ],
  [
    'credit',
    'Credit and sanctions',
    'Looks for court judgments, insolvency and sanctions.',
    'A credit reference agency',
    (t, bad) =>
      each(t, i =>
        bad && !i
          ? 'score 412 of 999, 1 court judgment, not on a sanctions list'
          : 'score 881 of 999, no court judgments, not on a sanctions list',
      ),
  ],
  [
    'income',
    'Income through the bank',
    'Reads the salary from the bank account, with permission.',
    'An open banking company',
    (t, bad) => {
      const share = monthlyRent(t) / (names(t).length || 1);
      return each(t, i =>
        bad && !i
          ? `about ${pounds(share * 1.6)} a month, less than 2.5 times the share of the rent`
          : `about ${pounds(share * 3.2)} a month, 3.2 times the share of the rent`,
      );
    },
  ],
  [
    'guarantor',
    'Guarantor service',
    'A company that stands in when a tenant cannot pay.',
    'A guarantor company',
    (t, bad) =>
      bad ? ['Refused: the income is too low'] : ['Accepted', `Example price: ${pounds(monthlyRent(t) * 0.7)} once`],
  ],
  [
    'licence',
    'Property licence',
    'Looks up whether the council asks for a licence.',
    'A licence data company',
    (t, bad) =>
      bad ? ['A selective licence is needed here, and none was found'] : ['No licence is needed at this address'],
  ],
  [
    'rents',
    'Comparable rents',
    'Shows what similar homes nearby are let for.',
    'A property data company',
    (t, bad) => {
      const r = monthlyRent(t);
      return [
        ...[0.94, 1.01, 1.06].map(
          (k, i) => `Example home ${'ABC'[i]}: ${pounds(round(r * k * (bad ? 0.85 : 1)))} a month`,
        ),
        bad ? 'The rent is above homes nearby' : 'The rent fits with homes nearby',
      ];
    },
  ],
  [
    'deposit',
    'Deposit registration',
    'Registers the deposit with a protection scheme.',
    'Membership of a scheme and its keys',
    (t, bad) => {
      const d = t.detail?.deposit?.amount || 0;
      return !d
        ? ['There is no deposit to register']
        : bad
          ? ['Refused: the postcode of the landlord is missing']
          : [`Registered: ${pounds(d)}`, `Certificate TEST-${t.id}`];
    },
  ],
  [
    'cover',
    'Rent protection',
    'Insures the rent.',
    'An insurance partner',
    (t, bad) =>
      bad
        ? ['Refused: the references are not complete']
        : [
            `Cover up to ${pounds(monthlyRent(t) * 12)} from ${plus(1)}`,
            `Example price: ${pounds(monthlyRent(t) * 0.03)} a month`,
          ],
  ],
  [
    'utilities',
    'Council and suppliers',
    'Tells the council and the suppliers who moves in.',
    'A utility notification company',
    (t, bad) => [
      'Council tax: example council, told',
      'Water: example water, told',
      `Electricity: ${bad ? 'supplier not found, ask for the meter number' : 'example energy, told'}`,
      'Gas: example energy, told',
    ],
  ],
  [
    'collection',
    'Monthly rent by direct debit',
    'Collects the rent every month.',
    'A direct debit company',
    (t, bad) =>
      bad
        ? [`${pounds(monthlyRent(t))} failed: not enough money in the account`, `Tried again on ${plus(3)}`]
        : [`${pounds(monthlyRent(t))} collected`, `Paid out on ${plus(3)}`],
  ],
];
const list = SERVICES.map(([key, name, does, needs]) => ({ key, name, does, needs })),
  KV = 'test_services';
const isOn = () => repo.kvGet(KV)?.on === true,
  results = id => repo.kvGet(`${KV}:${id}`) || {};

export function testServiceRoutes(app) {
  app.get('/api/test-services', (req, res) => res.json({ on: isOn(), services: list }));
  app.put(
    '/api/test-services',
    tx(req => {
      if (!req.user.isAdmin) fail(403, 'Only an agency admin can change this');
      if (typeof req.body?.on !== 'boolean') fail(400, 'on must be true or false');
      repo.kvSet(KV, { on: req.body.on });
      log(req.user, `switched the test services ${req.body.on ? 'on' : 'off'}`);
      return { on: isOn(), services: list };
    }),
  );
  app.get('/api/tenancies/:id/test-services', (req, res) => {
    const t = tenancyOf(req);
    res.json({ on: isOn(), services: list, results: isOn() ? results(t.id) : {} });
  });
  app.post(
    '/api/tenancies/:id/test-services',
    tx(req => {
      // { service: a key or "all", outcome: "ok" or "problem" }
      const t = tenancyOf(req),
        { service, outcome } = req.body || {},
        run = SERVICES.filter(([key]) => service === 'all' || key === service);
      if (!isOn()) fail(409, 'Switch the test services on first, under Manage branch > Integrations');
      if (!run.length) fail(400, 'Choose a service');
      if (!['ok', 'problem'].includes(outcome)) fail(400, 'Choose an outcome');
      const made = Object.fromEntries(
        run.map(([key, , , , result]) => [key, { outcome, date: today(), lines: result(t, outcome === 'problem') }]),
      );
      repo.kvSet(`${KV}:${t.id}`, { ...results(t.id), ...made });
      return { on: true, services: list, results: results(t.id) };
    }),
  );
  app.delete(
    '/api/tenancies/:id/test-services',
    tx(req => {
      const t = tenancyOf(req);
      repo.kvSet(`${KV}:${t.id}`, {});
      return { on: isOn(), services: list, results: {} };
    }),
  );
}
