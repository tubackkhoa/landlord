import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Page, Card, Button } from '../components/ui';
import { api, base, TITLES } from '../lib/api';
import { follow, joinName } from '../lib/tenancy';

// Mirrors the "Add new landlord" form of the original app
const SECTIONS = [
  ['Landlord details', [['title', 'Title', ['', ...TITLES]], ['forename', 'First name'], ['middlename', 'Middle name(s) (optional)'], ['surname', 'Last name'],
    ['greeting', 'Preferred email greeting'], ['fullname', 'Full name (displayed on contracts)'], ['phone', 'Phone (optional)'], ['email', 'Email', 'email'], ['dob', 'Date of birth (optional)', 'date']]],
  ["Landlord's residential address", [['country', 'Country', ['United Kingdom', 'Other']], ['address1', 'Address line 1'], ['address2', 'Address line 2'], ['city', 'Town or city'], ['postcode', 'Postcode']]],
  ['Landlord bank details', [['accountName', 'Account name'], ['accountNumber', 'Account number'], ['sortCode', 'Sort code']]],
];

const autoFullname = v => joinName(v.forename, v.middlename, v.surname);
const autoGreeting = v => joinName(v.title, v.surname);

export default function LandlordAdd() {
  const nav = useNavigate();
  const [v, setV] = useState({ isCompany: 'no', country: 'United Kingdom' });
  // the full name and greeting fill themselves in from the name fields, until they are changed by hand
  const set = k => e => {
    const n = { ...v, [k]: e.target.value };
    if (['title', 'forename', 'middlename', 'surname'].includes(k)) {
      n.fullname = follow(v.fullname, autoFullname(v), autoFullname(n));
      n.greeting = follow(v.greeting, autoGreeting(v), autoGreeting(n));
    }
    setV(n);
  };
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const submit = async e => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
    const name = v.fullname?.trim() || autoFullname(v);
    const l = await api('/landlords', { method: 'POST', body: {
      name, email: v.email, phone: v.phone || '', companyName: v.isCompany === 'yes' ? v.companyName : null,
      address: { address1: v.address1, address2: v.address2, city: v.city, postcode: v.postcode, country: v.country },
      aml: { amlCheck: null, supportsAml: true }, propertyIds: [],
      detail: { contactDetails: { title: v.title, forename: v.forename, middlename: v.middlename, surname: v.surname, salutation: v.greeting }, dateOfBirth: v.dob || null, bankAccount: { accountName: v.accountName, accountNumber: v.accountNumber, accountSortCode: v.sortCode } },
    } });
    nav(`${base}/landlords/${l.id}`);
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <Page title="Add new landlord">
      <form onSubmit={submit}>
        <Card>
          <div className="form-grid">
            <label>Is landlord a company?
              <select className="input" value={v.isCompany} onChange={set('isCompany')}><option value="no">No</option><option value="yes">Yes</option></select></label>
            {v.isCompany === 'yes' && <label>Company name<input className="input" value={v.companyName || ''} onChange={set('companyName')} /></label>}
            {SECTIONS.map(([h, fields]) => [
              <h3 key={h}>{h}</h3>,
              ...fields.map(([k, label, t]) => (
                <label key={k}>{label}
                  {Array.isArray(t) ? <select className="input" value={v[k] || ''} onChange={set(k)}>{t.map(o => <option key={o} value={o}>{o || 'Choose…'}</option>)}</select>
                    : <input className="input" type={t || 'text'} required={['forename', 'surname', 'email'].includes(k)} value={v[k] || ''} onChange={set(k)} />}
                </label>
              )),
            ])}
          </div>
        </Card>
        {err && <p className="error" role="alert">{err}</p>}
        <div style={{ display: 'flex', gap: 10 }}><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save landlord'}</Button><Button type="button" variant="ghost" onClick={() => nav(-1)}>Cancel</Button></div>
      </form>
    </Page>
  );
}
