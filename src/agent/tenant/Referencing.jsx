import { useState } from 'react';
import { affordable } from '../../../shared/tenancy';
import { Badge, Button, Card, DataTable, Field, Form, Modal, Tabs } from '../../components/ui';
import { api, fmtDate, money, titleCase } from '../../lib/api';
import { Referee } from './Referee';
import { f, req } from './TenantForm';

export const refState = x =>
  x?.passedAt
    ? `accepted by ${x.passedBy} on ${fmtDate(x.passedAt)}`
    : x?.rejectedAt
      ? `rejected by ${x.rejectedBy} on ${fmtDate(x.rejectedAt)}`
      : x?.submittedAt
        ? `form received ${fmtDate(x.submittedAt)}, ready for review`
        : x?.note
          ? `form sent back (${x.note})`
          : 'waiting for the form';
export const when = d => (d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '-');

const RESULT = { passed: ['green', 'Passed'], attention: ['amber', 'Needs attention'], failed: ['red', 'Failed'] },
  CHECKS = [
    ['id', 'ID'],
    ['credit', 'Credit'],
    ['residential', 'Residential'],
    ['income', 'Income'],
  ];
const FILES = { id: ['id'], credit: [], residential: ['address'], income: ['income', 'other'] };
const HELP = {
  id: "Compare the photo with the person, and check their right to rent. This site doesn't do it for you.",
  credit:
    "Order a credit check from your own provider and record the result here. This site doesn't check credit files.",
  residential: 'Ask the current landlord with the button below, or call them.',
  income: 'Compare the income with the payslips or bank statements, and ask the employer.',
};

export function Referencing({ t, x, act, busy, path }) {
  const r = t.portal?.[x.id]?.references || {},
    a = r.answers || {},
    [sec, setSec] = useState('id'),
    [ask, setAsk] = useState(''),
    [info, setInfo] = useState(false),
    at = `${path}/references`,
    decided = r.passedAt || r.rejectedAt,
    share = t.rentShares[x.id],
    can = affordable(a.yearlyIncome),
    k = r.checks?.[sec];
  const decide = (body, q) => (!q || confirm(q)) && act(() => api(at, { method: 'POST', body })),
    rows = list =>
      list.map(
        ([l, y]) =>
          y != null &&
          y !== '' && (
            <Field key={l} label={l}>
              {y}
            </Field>
          ),
      );
  const feed = (
    <Card
      title="Activity feed"
      extra={
        <Button variant="outline" onClick={() => setInfo(true)}>
          Add information
        </Button>
      }
    >
      <DataTable
        rows={[...(r.feed || [])].reverse().map((y, i) => ({ ...y, id: i }))}
        empty="Nothing yet"
        columns={[
          { key: 'a', title: 'When', width: 150, render: y => when(y.at) },
          { key: 'b', title: 'Who', width: 150, render: y => y.by },
          { key: 't', title: 'What', render: y => y.text },
        ]}
      />
      {info && (
        <Modal title="Add information" onClose={() => setInfo(false)}>
          <Form
            submitLabel="Add"
            fields={[f('text', 'What should colleagues know?', 'textarea', req)]}
            onSubmit={async v => {
              await api(`${at}/feed`, { method: 'POST', body: v });
              setInfo(false);
              act(async () => {});
            }}
          />
        </Modal>
      )}
    </Card>
  );
  const guarantor = !x.guarantor?.name && t.tenancy.stage !== 6 && (
    <Button
      variant="ghost"
      disabled={busy}
      onClick={() =>
        confirm('Email this tenant and ask them to suggest a guarantor?') &&
        act(() => api(`${at}/guarantor`, { method: 'POST' }), 'The tenant is asked for a guarantor')
      }
    >
      Request a guarantor
    </Button>
  );
  if (!r.submittedAt)
    return (
      <>
        <Card title="References">
          <p>
            {x.referencing?.required === false
              ? 'This tenant does not have to fill in a reference form.'
              : `This tenant's references: ${refState(r)}.`}
          </p>
          {x.referencing?.sections && (
            <p className="muted">
              In the old system:{' '}
              {Object.entries(x.referencing.sections)
                .filter(([, y]) => y)
                .map(([l, y]) => `${titleCase(l)}: ${y}`)
                .join(', ')}
            </p>
          )}
          {guarantor}
        </Card>
        {r.feed?.length > 0 && feed}
      </>
    );
  return (
    <>
      <Card
        title="Decision"
        extra={
          r.passedAt ? (
            <Badge tone="green">Accepted</Badge>
          ) : r.rejectedAt ? (
            <Badge tone="red">Rejected</Badge>
          ) : (
            <Badge tone="amber">Ready for review</Badge>
          )
        }
      >
        <p>
          {decided
            ? `This applicant was ${refState(r)}.`
            : 'Check each part below, then decide. The tenant sees that they are accepted or rejected, not your notes.'}
        </p>
        <div className="actions">
          {decided ? (
            t.tenancy.stage <= 4 && (
              <Button variant="outline" disabled={busy} onClick={() => decide({ result: 'reopened' })}>
                Reopen
              </Button>
            )
          ) : (
            <>
              <Button
                disabled={busy}
                onClick={() => decide({ result: 'passed' }, `Accept ${x.contactDetails?.fullname}?`)}
              >
                Accept applicant
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => decide({ result: 'rejected' }, `Reject ${x.contactDetails?.fullname}?`)}
              >
                Reject applicant
              </Button>
              <Button variant="ghost" onClick={() => setAsk('back')}>
                Send back to the tenant
              </Button>
            </>
          )}
          {guarantor}
        </div>
      </Card>
      <Card>
        <Tabs
          items={CHECKS.map(([key, label]) => ({
            key,
            label: `${label}${r.checks?.[key] ? `: ${RESULT[r.checks[key].result][1].toLowerCase()}` : ''}`,
          }))}
          value={sec}
          onChange={setSec}
        />
        <p>
          {k ? (
            <>
              <Badge tone={RESULT[k.result][0]}>{RESULT[k.result][1]}</Badge>{' '}
              <span className="sub">
                {k.by}, {fmtDate(k.at)}
                {k.note && `: ${k.note}`}
              </span>
            </>
          ) : (
            <span className="muted">{HELP[sec]}</span>
          )}
        </p>
        {!decided && (
          <p>
            <Button variant="outline" onClick={() => setAsk('check')}>
              {k ? 'Change the result' : 'Record the result'}
            </Button>
          </p>
        )}
        {sec === 'id' &&
          rows([
            ['Date of birth', fmtDate(a.dateOfBirth)],
            ['Nationality', a.nationality],
            ['Share code', a.shareCode || 'Not given'],
            ['National Insurance number', a.nationalInsurance],
            [
              'Emergency contact',
              [a.emergencyName, a.emergencyRelationship, a.emergencyPhone].filter(Boolean).join(' · '),
            ],
          ])}
        {sec === 'credit' &&
          rows([
            ['Debt judgment, bankruptcy or arrangement in the last 6 years', a.adverseCredit ? 'Yes' : 'No'],
            ['Details', a.adverseCreditDetails],
          ])}
        {sec === 'residential' && (
          <>
            {rows([
              ['Current address', a.currentAddress],
              ['Lives there', a.housing],
              ['Since', a.movedIn && fmtDate(a.movedIn)],
              ['Previous addresses', a.previousAddresses],
            ])}
            {a.housing === 'Renting' && (
              <Referee
                kind="landlord"
                name={a.landlordName}
                contact={a.landlordContact}
                {...{ r, act, busy, at, decided }}
              />
            )}
          </>
        )}
        {sec === 'income' && (
          <>
            <p className={can >= share ? 'done' : 'alert'}>
              On the declared income of {money(a.yearlyIncome, false)} a year they can afford {money(can, false)} a
              month. Their share of the rent is {money(share, false)}.
            </p>
            {rows([
              ['Work', a.employment],
              ['Job title', a.position],
              ['Contract', a.contractType],
              ['Since', a.employedSince && fmtDate(a.employedSince)],
              ['Savings', a.savings != null && a.savings !== '' ? money(a.savings, false) : ''],
              ['Notes from the tenant', a.notes],
            ])}
            {a.employment === 'Employed' && (
              <Referee
                kind="employer"
                name={a.employerName}
                contact={a.employerContact}
                {...{ r, act, busy, at, decided }}
              />
            )}
          </>
        )}
        {(r.files || [])
          .filter(y => FILES[sec].includes(y.type))
          .map(y => (
            <p key={y.fileId}>
              <a href={`/api/files/${y.fileId}`} target="_blank" rel="noreferrer">
                {y.fileName}
              </a>
            </p>
          ))}
      </Card>
      {feed}
      {ask === 'back' && (
        <Modal title="Send back to the tenant" onClose={() => setAsk('')}>
          <Form
            submitLabel="Send back"
            fields={[f('note', 'What should the tenant change?', 'textarea', req)]}
            onSubmit={async v => {
              await api(at, { method: 'POST', body: { result: 'returned', ...v } });
              setAsk('');
              act(async () => {});
            }}
          />
        </Modal>
      )}
      {ask === 'check' && (
        <Modal title={`${CHECKS.find(([y]) => y === sec)[1]} check`} onClose={() => setAsk('')}>
          <Form
            initial={{ result: k?.result || 'passed', note: k?.note }}
            fields={[
              f('result', 'Result', 'select', { ...req, options: Object.entries(RESULT).map(([y, [, l]]) => [y, l]) }),
              f('note', 'Note for colleagues (optional)', 'textarea'),
            ]}
            onSubmit={async v => {
              await api(`${at}/checks/${sec}`, { method: 'PUT', body: v });
              setAsk('');
              act(async () => {});
            }}
          />
        </Modal>
      )}
    </>
  );
}
