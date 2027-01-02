// The steps of the tenancy application
import { BILLS_HELP, hasFloors, HOME_TYPES } from '../../../shared/application.js';
import { repo } from '../../core/db.js';
import { fail, tx } from '../../core/http.js';
import { notifyAgency, tenancyPage } from '../../email/notify.js';
import { moveOn, tenantState, tenantSteps } from '../../tenancies/lifecycle.js';
import { mustHaveOpened, ownRow, records, savePhone, setAccount, setState } from './state.js';
import { count, marketing, obj, oneOf, phone, text, TITLES, yesNo } from './validate.js';
import { me } from './view.js';

// Only these fields are stored per application step; anything else in the request is dropped
export const STEPS = {
  yourDetails: b =>
    b.confirmed !== true
      ? fail(400, 'Please confirm that your details are correct')
      : b.electronicDocuments !== true
        ? fail(400, 'Please agree to receive your documents electronically')
        : {
            confirmed: true,
            electronicDocuments: true,
            title: oneOf(b.title, TITLES, 'Title'),
            firstName: text(b.firstName, 'First name'),
            lastName: text(b.lastName, 'Last name'),
            phoneNumber: phone(b.phoneNumber),
          },
  tenancyDocuments: b =>
    b.reviewed === true ? { reviewed: true } : fail(400, 'Please confirm you have read the terms'),
  tenancyGuide: b => ({ signature: text(b.signature, 'Signature', { max: 120 }) }),
  metadata: b => {
    const isStudent = yesNo(b.isStudent, 'are you a full-time student?'),
      firstTimeRenting = yesNo(b.firstTimeRenting, 'is this your first time renting?');
    const propertyType = oneOf(b.propertyType, HOME_TYPES, 'Property type') || fail(400, 'Choose the property type'),
      bedrooms = count(b.bedrooms, 'Bedrooms', 0, 20),
      occupants = count(b.occupants, 'The number of people', 1, 50),
      households = count(b.households, 'The number of households', 1, occupants);
    return {
      isStudent,
      firstTimeRenting,
      propertyType,
      ...(hasFloors(propertyType) && { aboveGroundFloor: yesNo(b.aboveGroundFloor, 'is it above the ground floor?') }),
      bedrooms,
      occupants,
      households,
      utilitiesHelp:
        oneOf(b.utilitiesHelp, Object.keys(BILLS_HELP), 'Help with bills') ||
        fail(400, 'Say whether you would like help with the bills'),
    };
  },
  marketingPreferences: b => marketing(obj(b.marketing ?? b)),
};
const stepOf = req => (Object.hasOwn(STEPS, req.params.step) ? req.params.step : fail(404, 'unknown application step'));

export const place = t => [t.property.address.address1, t.property.address.postcode].filter(Boolean).join(', ');

// The last step finishes this tenant's sign up; when everyone is done, the tenancy goes on to referencing
function finishApplication(req) {
  const t = records(req).find(x => ownRow(x, [req.tid])),
    own = t && ownRow(t, [req.tid]);
  if (!own || own.stage > 2) return;
  const done = tenantState(req.tid).application || {};
  if (!tenantSteps(t).every(k => done[k])) return;
  repo.update('tenancies', t.id, {
    detail: { ...t.detail, tenants: t.detail.tenants.map(x => (x.id === own.id ? { ...x, stage: 4 } : x)) },
  });
  notifyAgency(
    'A tenant completed their application',
    `${own.contactDetails?.fullname} completed the application for ${place(t)}. Their reference form comes next.`,
    tenancyPage(t.id),
  );
  moveOn(t.id);
}

export function applicationRoutes(r) {
  r.put(
    '/application/:step',
    tx(req => {
      const step = stepOf(req),
        value = STEPS[step](obj(req.body)),
        t = records(req).find(x => ownRow(x, [req.tid]));
      if (step === 'tenancyDocuments') mustHaveOpened(req, t, 'terms', 'agreement');
      if (step === 'tenancyGuide') mustHaveOpened(req, t, 'guide');
      setState(req.tid, { application: { ...tenantState(req.tid).application, [step]: value } });
      if (step === 'yourDetails') savePhone(req, value.phoneNumber);
      if (step === 'marketingPreferences') setAccount(req, { marketing: value });
      finishApplication(req);
      return me(req);
    }),
  );
  r.delete('/application/:step', (req, res) => {
    const step = stepOf(req),
      application = { ...tenantState(req.tid).application };
    if (!(step in application)) fail(404, 'this step has not been saved');
    delete application[step];
    setState(req.tid, { application });
    res.json(me(req));
  });
}
