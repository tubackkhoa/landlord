// The application form that agents send to someone who wants to rent a property. It is public: the long random token in its
// address is the only key, it shows nothing but the property and the applicant's own details, and it can be sent once.
import { db, origin, repo } from '../core/db.js';
import { fail, tx } from '../core/http.js';
import { newToken } from '../core/passwords.js';
import { isEmail } from '../core/validate.js';
import { gmailStatus, sendGmail } from '../email/gmail.js';
import { applicationMessage } from '../email/messages.js';
import { notifyAgency } from '../email/notify.js';

export const EMPLOYMENT = ['Employed', 'Self-employed', 'Student', 'Retired', 'Not working'];
const byToken = token => {
  const row =
      /^[\w-]{32}$/.test(token) &&
      db.prepare("SELECT id FROM applications WHERE json_extract(data, '$.token') = ?").get(token),
    a = row && repo.get('applications', row.id);
  return a && a.status !== 'archived' ? a : fail(404, 'This form no longer exists. Please contact the agency.');
};
const text = (v, label, { required = true, max = 200 } = {}) => {
  if (v != null && typeof v !== 'string' && typeof v !== 'number') fail(400, `${label} is not valid`);
  const s = String(v ?? '').trim();
  if (required && !s) fail(400, `${label} is required`);
  if (s.length > max) fail(400, `${label} is too long`);
  return s;
};
const number = (v, label, max) => {
  const n = Number(text(v, label));
  return Number.isInteger(n) && n >= 0 && n <= max ? n : fail(400, `${label} must be a whole number`);
};
const date = v =>
  /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !isNaN(new Date(v)) ? v : fail(400, 'Move in date is not valid');
const view = a => ({
  address: a.propertyAddress,
  name: a.applicantName,
  email: a.applicantEmail,
  phone: a.applicantPhoneNumber || '',
  complete: !!a.applicationIsComplete,
  employment: EMPLOYMENT,
});

export const linkOf = a => `${origin()}/#/apply/${a.token}`;

export function publicForm(app) {
  app.get('/api/apply/:token', (req, res) => res.json(view(byToken(req.params.token))));
  app.post(
    '/api/apply/:token',
    tx(req => {
      const a = byToken(req.params.token),
        b = req.body && typeof req.body === 'object' ? req.body : {};
      if (a.applicationIsComplete) fail(409, 'You have already sent this form');
      const phone = text(b.phone, 'Phone', { max: 30 });
      if (phone.replace(/\D/g, '').length < 7) fail(400, 'Phone is not valid');
      if (!EMPLOYMENT.includes(b.employment)) fail(400, 'Choose your work situation');
      const answers = {
        currentAddress: text(b.currentAddress, 'Current address', { max: 400 }),
        moveInDate: date(b.moveInDate),
        people: number(b.people, 'People moving in', 30),
        employment: b.employment,
        yearlyIncome: number(b.yearlyIncome, 'Yearly income', 1e8),
        pets: !!b.pets,
        notes: text(b.notes, 'Notes', { required: false, max: 2000 }),
      };
      repo.update('applications', a.id, {
        applicantName: text(b.name, 'Full name'),
        applicantPhoneNumber: phone,
        answers,
        applicationIsComplete: true,
        completedAt: new Date().toISOString(),
      });
      notifyAgency(
        'New application',
        `${a.applicantName} filled in the application form for ${[a.propertyAddress?.line1, a.propertyAddress?.postcode].filter(Boolean).join(', ')}.`,
        '/company/main/prequal-applications',
      );
      return { ok: true };
    }),
  );
}

export function applicationRoutes(app) {
  // The link to the form, for the agent to copy; with { email: true } it is also emailed to the applicant
  app.post('/api/applications/:id/send', async (req, res) => {
    let a = (/^\d{1,15}$/.test(req.params.id) && repo.get('applications', req.params.id)) || fail(404, 'not found');
    if (a.applicationIsComplete) fail(409, 'This application is already complete');
    if (a.status === 'archived') fail(409, 'Unarchive this application first');
    if (!a.token) a = repo.update('applications', a.id, { token: newToken() }); // imported ones have none
    if (!req.body?.email) return res.json({ link: linkOf(a) });
    if (!gmailStatus().ready) fail(503, "Gmail isn't connected yet");
    if (!isEmail(a.applicantEmail)) fail(400, 'Applicant email is not valid');
    const out = await sendGmail(applicationMessage(a, linkOf(a)));
    if (out.status !== 'sent') fail(502, `The email could not be sent: ${out.error}`);
    if (repo.get('applications', a.id)) repo.update('applications', a.id, { dateFormSent: new Date().toISOString() });
    res.json({ link: linkOf(a), sentTo: a.applicantEmail });
  });
}
