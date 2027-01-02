import { db, repo } from '../core/db.js';
import { fail, tx } from '../core/http.js';
import { validDate } from '../core/validate.js';
import { notifyAgency, tenancyPage } from '../email/notify.js';
import { addFeed, people, referencesOf, save, text } from './store.js';

// The tenant's landlord and employer answer a short form behind a long random link (like tenancies/apply.js). It can be sent once
export const REFEREES = {
  landlord: {
    name: 'landlordName',
    contact: 'landlordContact',
    ask: [
      ['lived', 'Did this person live at the address?', 'yesno'],
      ['from', 'Moved in', 'date'],
      ['until', 'Moved out, or will move out', 'date', false],
      ['rent', 'Monthly rent (£)', 'number'],
      ['late', 'Was the rent ever late?', 'yesno'],
      ['damage', 'Damage or deductions from the deposit', 'text', false],
      ['condition', 'Was the home kept in good condition?', 'yesno'],
      ['again', 'Would you rent to them again?', 'yesno'],
      ['notes', 'Anything else', 'text', false],
    ],
  },
  employer: {
    name: 'employerName',
    contact: 'employerContact',
    ask: [
      ['employed', 'Does this person work for you?', 'yesno'],
      ['position', 'Their job title', 'text'],
      ['contract', 'Contract', ['Permanent', 'Fixed term', 'Zero hours', 'Other']],
      ['basis', 'Hours', ['Full-time', 'Part-time']],
      ['since', 'Started on', 'date'],
      ['income', 'Yearly income before tax (£)', 'number'],
      ['bonus', 'Guaranteed overtime or bonus a year (£)', 'number', false],
      ['notes', 'Anything else', 'text', false],
    ],
  },
};
const byToken = token => {
  if (!/^[\w-]{32}$/.test(token)) fail(404, 'This form no longer exists');
  for (const { key, data } of db
    .prepare("SELECT key, data FROM kv WHERE key LIKE 'tenant#_state:%' ESCAPE '#' AND data LIKE ?")
    .all(`%${token}%`)) {
    const x = JSON.parse(data).references || {},
      kind = Object.keys(x.referees || {}).find(k => x.referees[k].token === token),
      tenantId = +key.split(':')[1];
    if (!kind) continue;
    const t = repo.all('tenancies').find(t => people(t).some(p => p.id === tenantId));
    if (t && !x.passedAt && !x.rejectedAt)
      return {
        tenantId,
        kind,
        referee: x.referees[kind],
        tenant: people(t).find(p => p.id === tenantId),
        answers: x.answers || {},
        t,
      };
  }
  return fail(404, 'This form no longer exists. The agency may already have finished its checks.');
};
export const setReferee = (id, kind, patch) => {
  const x = referencesOf(id);
  save(id, { ...x, referees: { ...x.referees, [kind]: { ...x.referees?.[kind], ...patch } } });
};

export function refereeForm(app) {
  // public
  const view = x => ({
    kind: x.kind,
    agency: repo.kvGet('company')?.name,
    tenant: x.tenant.contactDetails?.fullname,
    address: x.kind === 'landlord' ? x.answers.currentAddress || '' : '',
    name: x.referee.name,
    complete: !!x.referee.completedAt,
    ask: REFEREES[x.kind].ask,
  });
  app.get('/api/referee/:token', (req, res) => res.json(view(byToken(req.params.token))));
  app.post(
    '/api/referee/:token',
    tx(req => {
      const x = byToken(req.params.token),
        b = req.body && typeof req.body === 'object' ? req.body : {};
      if (x.referee.completedAt) fail(409, 'You have already sent this form');
      const out = Object.fromEntries(
        REFEREES[x.kind].ask.map(([k, label, type, required = true]) => {
          const v = text(b[k], label, { required, max: 2000 });
          if (!v) return [k, ''];
          if (type === 'yesno' && !['Yes', 'No'].includes(v)) fail(400, `${label}: choose yes or no`);
          if (Array.isArray(type) && !type.includes(v)) fail(400, `${label}: choose one of the answers`);
          if (type === 'number' && !(Number(v) >= 0 && Number(v) <= 1e8)) fail(400, `${label} must be a number`);
          return [k, type === 'date' ? validDate(v, label).slice(0, 10) : v];
        }),
      );
      setReferee(x.tenantId, x.kind, {
        answers: out,
        filledInBy: text(b.name, 'Your name'),
        completedAt: new Date().toISOString(),
      });
      addFeed(x.tenantId, text(b.name, 'Your name'), `Sent the ${x.kind} reference`);
      notifyAgency(
        'A reference has arrived',
        `The ${x.kind} of ${x.tenant.contactDetails?.fullname} filled in the reference form.`,
        tenancyPage(x.t.id),
      );
      return { ok: true };
    }),
  );
}
