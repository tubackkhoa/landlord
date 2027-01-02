import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { FaCheckCircle } from 'react-icons/fa';
import { BILLS_HELP, hasFloors, HOME_TYPES } from '../../shared/application';
import { Button, Card, Page } from '../components/ui';
import { useSave } from '../components/useSave';
import { TITLES } from '../lib/api';
import { loading, useTenant, write } from './common';

const APP_STEPS = [
  ['yourDetails', 'Confirm contact details'],
  ['tenancyDocuments', 'Read the terms of your tenancy'],
  ['tenancyGuide', 'Read and sign your Tenancy Guide'],
  ['metadata', 'Help us get to know you'],
  ['marketingPreferences', 'Confirm your marketing preferences'],
];

const appSteps = me => APP_STEPS.filter(([k]) => me.steps.includes(k)); // the contract and guide only when the agent has added them

export function ApplicationPreview() {
  const { data: me, error } = useTenant();
  const nav = useNavigate();
  if (!me) return loading(error);
  const steps = appSteps(me),
    isDone = k => me.status[k]?.completed,
    left = steps.filter(([k]) => !isDone(k)).length,
    t = me.tenant.id;
  return (
    <Page>
      <Card className="narrow">
        <h1>
          {left
            ? left < steps.length
              ? 'Continue your application'
              : 'Time to get started on your application'
            : 'Your application'}
        </h1>
        <p>
          {left
            ? "There are a few things you'll need to do to progress your tenancy application:"
            : 'You have completed every step.'}
        </p>
        <ul className="checks apply-list">
          {steps.map(([k, l]) => (
            <li key={k} className={isDone(k) ? 'done' : 'todo'}>
              <span>{l}</span>
              {isDone(k) && (
                <Link to={`/tenant-application/${t}?step=${k}`} aria-label={`Edit: ${l}`}>
                  Edit
                </Link>
              )}
            </li>
          ))}
        </ul>
        {left > 0 ? (
          <Button onClick={() => nav(`/tenant-application/${t}`)}>
            {left < steps.length ? 'Continue' : 'Get started'}
          </Button>
        ) : (
          <Button onClick={() => nav(`/tenant/${t}/tenancy-home/overview`)}>Go to my homepage</Button>
        )}
      </Card>
    </Page>
  );
}

// 5-step application wizard; each step is saved to the tenant's state
export function Application() {
  const { data: me, error } = useTenant();
  const nav = useNavigate();
  const edit = useSearchParams()[0].get('step'),
    started = useRef(false); // ?step= changes one step that was completed before
  const [i, setI] = useState(0);
  const [v, setV] = useState({});
  const [opened, setOpened] = useState([]);
  const { save, busy, error: saveError } = useSave();
  // saved answers first, then what the agent already holds
  useEffect(() => {
    if (me) {
      if (!started.current) {
        started.current = true;
        const all = appSteps(me);
        setI(
          Math.max(
            0,
            all.findIndex(([k]) => (edit ? k === edit : !me.status[k]?.completed)),
          ),
        );
      }
      const { marketingPreferences, ...steps } = me.state.application;
      setV({
        ...me.status.yourDetails?.latestDetails,
        ...Object.assign({}, ...Object.values(steps)),
        email: me.tenant.email,
        phoneNumber: me.tenant.contactDetails.phone,
        marketing: { ...me.marketing },
      });
    }
  }, [me, edit]);
  if (!me) return loading(error);
  const steps = appSteps(me),
    [key, label] = steps[i],
    docsOf = type => me.documents.filter(d => d.type === type).slice(-1),
    wasOpened = d => opened.includes(d.id) || me.state.opened.includes(d.id);
  const docs = type =>
    docsOf(type).map(d => (
      <p key={d.id}>
        <a href={d.url} target="_blank" rel="noreferrer" onClick={() => setOpened(o => [...o, d.id])}>
          Open {d.name}
        </a>
        {wasOpened(d) && (
          <>
            {' '}
            <FaCheckCircle color="#5cb85c" title="Opened" />
          </>
        )}
      </p>
    ));
  const unread = (key === 'tenancyDocuments' ? ['terms', 'agreement'] : key === 'tenancyGuide' ? ['guide'] : [])
    .flatMap(docsOf)
    .some(d => !wasOpened(d));
  const set = k => e => setV({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const next = () =>
    save(async () => {
      await write(`application/${key}`, me.tenant.id, 'PUT', key === 'marketingPreferences' ? v.marketing : v);
      if (edit) nav(`/tenant-application-preview/${me.tenant.id}`);
      else if (i < steps.length - 1) setI(i + 1);
      else nav(`/tenant-application-completed/${me.tenant.id}`);
    });
  const inp = (k, l, type = 'text') => (
    <label key={k}>
      {l}
      <input className="input" type={type} value={v[k] ?? ''} onChange={set(k)} />
    </label>
  );
  const chk = (k, l) => (
    <label key={k} className="check wide">
      <input type="checkbox" checked={!!v[k]} onChange={set(k)} /> {l}
    </label>
  );
  const radios = (k, question, options) => (
      <fieldset key={k} className="wide choice">
        <legend>{question}</legend>
        {options.map(([value, l]) => (
          <label key={l} className="check">
            <input type="radio" name={k} checked={v[k] === value} onChange={() => setV({ ...v, [k]: value })} /> {l}
          </label>
        ))}
      </fieldset>
    ),
    YES_NO = [
      [true, 'Yes'],
      [false, 'No'],
    ];
  const num = (k, l, min) => (
    <label key={k}>
      {l}
      <input className="input" type="number" min={min} step="1" value={v[k] ?? ''} onChange={set(k)} />
    </label>
  );
  const answered = {
    yourDetails: v.confirmed && v.electronicDocuments,
    tenancyDocuments: v.reviewed && !unread,
    tenancyGuide: v.signature && !unread,
    metadata:
      [v.isStudent, v.firstTimeRenting, ...(hasFloors(v.propertyType) ? [v.aboveGroundFloor] : [])].every(
        x => typeof x === 'boolean',
      ) &&
      v.propertyType &&
      [v.bedrooms, v.occupants, v.households].every(x => x != null && x !== '') &&
      v.utilitiesHelp in BILLS_HELP,
    marketingPreferences: true,
  }[key];
  const mchk = (k, l) => (
    <label key={k} className="check wide">
      <input
        type="checkbox"
        checked={!!v.marketing?.[k]}
        onChange={e => setV({ ...v, marketing: { ...v.marketing, [k]: e.target.checked } })}
      />{' '}
      {l}
    </label>
  );
  return (
    <Page>
      <div className="steps">
        {steps.map(([k, l], n) => (
          <div key={k} className={n === i ? 'active' : ''}>
            <span>{n + 1}</span>
            {l}
          </div>
        ))}
      </div>
      <Card title={label}>
        <div className="form-grid">
          {key === 'yourDetails' && [
            <label key="t">
              Title
              <select className="input" value={v.title || ''} onChange={set('title')}>
                {['', ...TITLES].map(o => (
                  <option key={o} value={o}>
                    {o || 'Choose title'}
                  </option>
                ))}
              </select>
            </label>,
            inp('firstName', 'First Name'),
            inp('lastName', 'Last Name'),
            <label key="email">
              Email
              <input
                className="input"
                type="email"
                value={v.email ?? ''}
                disabled
                title="This is the email you sign in with. Contact your agent to change it."
              />
            </label>,
            inp('phoneNumber', 'Phone Number', 'tel'),
            chk('confirmed', 'I confirm that the details above are correct'),
            chk(
              'electronicDocuments',
              'I agree to receive my tenancy documents electronically, by email and in this account',
            ),
          ]}
          {key === 'tenancyDocuments' && (
            <div style={{ gridColumn: '1/-1' }}>
              <p>Please read the terms of your tenancy before continuing. You sign the agreement later.</p>
              {docs('terms')}
              {docs('agreement')}
              {unread && <p className="muted">Open every document above before you confirm.</p>}
              {chk('reviewed', 'I have read these terms')}
            </div>
          )}
          {key === 'tenancyGuide' && (
            <div style={{ gridColumn: '1/-1' }}>
              <p>The Tenancy Guide explains how your tenancy works. Type your full name to sign it.</p>
              {docs('guide')}
              {unread && <p className="muted">Open the guide before you sign.</p>}
              {inp('signature', 'Signature (full name)')}
            </div>
          )}
          {key === 'metadata' && [
            radios('isStudent', 'Are you a full-time student?', YES_NO),
            radios('firstTimeRenting', 'Is this your first time renting?', YES_NO),
            <label key="pt">
              What type of property are you moving into?
              <select
                className="input"
                value={HOME_TYPES.includes(v.propertyType) ? v.propertyType : ''}
                onChange={set('propertyType')}
              >
                {['', ...HOME_TYPES].map(o => (
                  <option key={o} value={o}>
                    {o || 'Choose a type'}
                  </option>
                ))}
              </select>
            </label>,
            num('bedrooms', 'How many bedrooms does it have?', 0),
            hasFloors(v.propertyType) && radios('aboveGroundFloor', 'Is it above the ground floor?', YES_NO),
            num('occupants', 'How many people will live there, with you?', 1),
            num('households', 'How many separate households are they?', 1),
            <p key="h" className="muted wide">
              A household is one person, a couple or a family. Friends who share a home are separate households.
            </p>,
            radios('utilitiesHelp', 'Would you like help managing your bills?', Object.entries(BILLS_HELP)),
          ]}
          {key === 'marketingPreferences' && [
            <p key="p" style={{ gridColumn: '1/-1' }}>
              How would you like to hear about offers relevant to your move?
            </p>,
            mchk('email', 'Email'),
            mchk('sms', 'Text message'),
            mchk('phone', 'Phone'),
          ]}
        </div>
        {saveError}
        <p style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          {edit ? (
            <Button variant="ghost" onClick={() => nav(`/tenant-application-preview/${me.tenant.id}`)}>
              Cancel
            </Button>
          ) : (
            i > 0 && (
              <Button variant="ghost" onClick={() => setI(i - 1)}>
                Back
              </Button>
            )
          )}
          <Button disabled={!answered || busy} onClick={next}>
            {edit ? 'Save' : i < steps.length - 1 ? 'Save and continue' : 'Submit'}
          </Button>
        </p>
      </Card>
    </Page>
  );
}

export function ApplicationCompleted() {
  const { data: me, error } = useTenant();
  if (!me) return loading(error);
  return (
    <Page>
      <Card className="narrow promo">
        <h1>You've completed your first step</h1>
        <p>
          {me.next ? (
            <>
              Next: <b>{me.next.title}</b>. {me.next.text}
            </>
          ) : (
            'Your agent has what they need for now. Your homepage shows the next step when it is ready.'
          )}
        </p>
        <p className="muted">
          You can access your account at any time to complete any outstanding actions. In the meantime, if you have any
          questions, please contact your agent.
        </p>
        <p style={{ display: 'flex', gap: 10 }}>
          {me.next && (
            <Link to={me.next.to}>
              <Button>Continue</Button>
            </Link>
          )}
          <Link to={`/tenant/${me.tenant.id}/tenancy-home/overview`}>
            <Button variant={me.next ? 'ghost' : 'primary'}>Go to my homepage</Button>
          </Link>
        </p>
      </Card>
    </Page>
  );
}
