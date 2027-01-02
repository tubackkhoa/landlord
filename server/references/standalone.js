// References kept outside a tenancy: the agent records each check, notes and the guarantor. Nobody is contacted.
import { repo } from '../core/db.js';
import { fail, tx } from '../core/http.js';
import { checkBody, checkId, isEmail } from '../core/validate.js';

const SECTIONS = ['id', 'credit', 'residential', 'income'],
  RESULTS = ['Pending Submission', 'In Review', 'Attention Required', 'Pass', 'Fail'];
const words = (v, label, max = 200) => {
  if (v != null && typeof v !== 'string') fail(400, `${label} must be text`);
  const s = (v || '').trim();
  return s.length > max ? fail(400, `${label} is too long`) : s;
};

// The applicant's status follows the four checks
const outcomeOf = all => {
  const r = SECTIONS.map(k => all.find(s => s.name === k)?.recommendation);
  return r.includes('Fail')
    ? 'Fail'
    : r.includes('Attention Required')
      ? 'Attention Required'
      : r.every(x => x === 'Pass')
        ? 'Pass'
        : r.some(x => x && x !== 'Pending Submission')
          ? 'In Review'
          : 'Pending Submission';
};

// change(applicant, body, user) -> [changed applicant, text for the activity feed]
const save = change =>
  tx((req, { user }) => {
    const r = repo.get('referencing', checkId(req.params.id)),
      i = r?.applicants.findIndex(a => String(a.id) === req.params.aid) ?? -1;
    if (i < 0) fail(404, 'not found');
    if (r.outcome && !req.path.endsWith('/feed'))
      fail(409, 'This reference is decided. Open it again before you change it.');
    const [next, text] = change(r.applicants[i], checkBody(req.body), req.params),
      by = user?.name || 'Agent';
    const applicants = r.applicants.with(i, {
      ...next,
      feed: [...(next.feed || []), { text, by, at: new Date().toISOString() }],
    });
    return repo.update('referencing', r.id, { applicants });
  });

export function referenceAppRoutes(app) {
  const at = '/api/referencing/:id/applicants/:aid';
  app.put(
    at,
    save((a, b) => {
      const fullName = words(b.fullName, 'Full name') || fail(400, 'Full name is required'),
        email = words(b.email, 'Email'),
        g = {
          fullName: words(b.guarantorName, 'Guarantor name'),
          email: words(b.guarantorEmail, 'Guarantor email'),
          phone: words(b.guarantorPhone, 'Guarantor phone'),
        };
      if ([email, g.email].some(x => x && !isEmail(x))) fail(400, 'Email is not valid');
      if (!g.fullName && (g.email || g.phone)) fail(400, "Enter the guarantor's name");
      return [
        {
          ...a,
          fullName,
          email,
          phone: words(b.phone, 'Phone'),
          guarantors: g.fullName ? [{ ...a.guarantors?.[0], ...g }, ...(a.guarantors || []).slice(1)] : [],
        },
        'Changed the details',
      ];
    }),
  );
  app.put(
    at + '/checks/:section',
    save((a, b, { section }) => {
      if (!SECTIONS.includes(section)) fail(404, 'not found');
      if (!RESULTS.includes(b.result)) fail(400, 'Choose the result');
      const note = words(b.note, 'Note', 2000),
        sections = [
          ...(a.sections || []).filter(s => s.name !== section),
          { name: section, recommendation: b.result, note },
        ];
      return [
        { ...a, sections, outcome: outcomeOf(sections) },
        `${section === 'id' ? 'ID' : section[0].toUpperCase() + section.slice(1)} check: ${b.result}${note ? `. ${note}` : ''}`,
      ];
    }),
  );
  app.post(
    at + '/feed',
    save((a, b) => [a, words(b.text, 'Note', 2000) || fail(400, 'Write a note')]),
  );
}
