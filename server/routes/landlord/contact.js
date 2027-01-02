import { repo } from '../../core/db.js';
import { fail } from '../../core/http.js';
import { myLandlords } from './scope.js';
import { text } from './validate.js';

export function contactRoutes(r) {
  // Contact details, one per landlord record. The email is the sign-in identity, so only the agent can change it.
  const toContact = l => ({
    id: l.id,
    name: l.name,
    companyName: l.companyName ?? null,
    email: l.email,
    phone: l.phone || '',
    address: {
      address1: '',
      address2: '',
      city: '',
      postcode: '',
      ...Object.fromEntries(Object.entries(l.address || {}).map(([k, v]) => [k, v ?? ''])),
    },
  });
  r.get('/contact', (req, res) => res.json(myLandlords(req).map(toContact)));
  r.put('/contact/:id', (req, res) => {
    const l =
      (req.user.landlordIds.includes(+req.params.id) && repo.get('landlords', req.params.id)) ||
      fail(404, 'landlord not found');
    const b = req.body || {};
    if ('email' in b && b.email !== l.email) fail(400, 'ask your agent to change your email, it is how you sign in');
    const name = text(b.name, 'name', { required: true }),
      phone = text(b.phone, 'phone', { max: 30 });
    if (phone && (!/^[+\d][\d\s()-]*$/.test(phone) || phone.replace(/\D/g, '').length < 7))
      fail(400, 'phone is not valid');
    const a = Object.fromEntries(
      ['address1', 'address2', 'city', 'postcode'].map(k => [
        k,
        text(b.address?.[k], k, { max: k === 'postcode' ? 12 : 200, required: k === 'address1' || k === 'postcode' }),
      ]),
    );
    const c = l.detail?.contactDetails,
      renamed = name !== l.name,
      parts = name.split(/\s+/);
    repo.update('landlords', l.id, {
      name,
      phone,
      address: { ...l.address, ...a },
      ...(l.detail && {
        detail: {
          ...l.detail,
          ...(renamed && { fullname: name }),
          ...(c && {
            contactDetails: {
              ...c,
              phone,
              ...(renamed && { fullname: name, forename: parts[0], middlename: '', surname: parts.slice(1).join(' ') }),
              address: { ...c.address, line1: a.address1, line2: a.address2, line3: a.city, postcode: a.postcode },
            },
          }),
        },
      }),
    });
    res.json(toContact(repo.get('landlords', l.id)));
  });
}
