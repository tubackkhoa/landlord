import { day, f, PROPERTY, req, today } from '../fields';

const MOVE_STATUS = [
  ['created', 'Created'],
  ['sent', 'In progress'],
  ['supplier-identified', 'Supplier identified'],
  ['succeeded', 'Completed'],
  ['failed', 'Failed'],
  ['cancelled', 'Cancelled'],
  ['not-applicable', 'N/A'],
];
const REF_OUTCOMES = ['Pending Submission', 'In Review', 'Attention Required', 'Pass', 'Fail', 'Not Available'].map(
  x => [x, x],
);

export const applicationsSpec = {
  noun: 'application',
  name: r => r.applicantName,
  addNote: 'Next you get a link to the application form, to email or copy.',
  fields: r => [
    PROPERTY,
    f('applicantName', 'Applicant name', 'text', req),
    f('applicantEmail', 'Applicant email', 'email', req),
    f('applicantPhoneNumber', 'Applicant phone'),
    ...(r
      ? [
          f('applicationIsComplete', 'Application completed', 'checkbox'),
          f('status', 'Status', 'select', {
            ...req,
            options: [
              ['active', 'Active'],
              ['archived', 'Archived'],
            ],
          }),
        ]
      : []),
  ],
  read: r => r,
  write: v => ({
    propertyId: v.propertyId,
    applicantName: v.applicantName,
    applicantEmail: v.applicantEmail,
    applicantPhoneNumber: v.applicantPhoneNumber || '',
    ...('status' in v && { applicationIsComplete: !!v.applicationIsComplete, status: v.status }),
  }),
};

export const movesSpec = {
  noun: 'utility move',
  name: r => `${r.type === 'move-in' ? 'Move in' : 'Move out'} on ${r.moveDate}`,
  addNote: 'Recorded here only. Suppliers are not contacted.',
  fields: r => [
    PROPERTY,
    f('type', 'Move type', 'select', {
      ...req,
      options: [
        ['move-out', 'Move out'],
        ['move-in', 'Move in'],
      ],
    }),
    f('moveDate', 'Date of move', 'date', req),
    f('tenancyId', 'Tenancy', 'select', { from: 'tenancies' }),
    ...(r?.utilityMoves || []).map((u, i) =>
      f('u' + i, `${u.type[0].toUpperCase()}${u.type.slice(1)} status`, 'select', { ...req, options: MOVE_STATUS }),
    ),
    ...(r ? [f('electricity', 'Electricity meter reading'), f('gas', 'Gas meter reading')] : []),
  ],
  initial: { type: 'move-out', moveDate: today() },
  read: r => ({
    propertyId: +r.propertyId,
    type: r.type,
    moveDate: r.moveDate,
    tenancyId: r.tenancyId || '',
    ...Object.fromEntries(r.utilityMoves.map((u, i) => ['u' + i, u.status])),
    ...r.meterReadings,
  }),
  write: (v, r) => ({
    propertyId: v.propertyId,
    type: v.type,
    moveDate: v.moveDate,
    tenancyId: v.tenancyId || null,
    ...(r && {
      utilityMoves: r.utilityMoves.map((u, i) => ({ ...u, status: v['u' + i] })),
      ...((v.electricity || v.gas || r.meterReadings) && {
        meterReadings: { electricity: v.electricity || '', gas: v.gas || '' },
      }),
    }),
  }),
};

export const referencingSpec = {
  noun: 'reference',
  name: r => `the references of ${r.applicants.map(a => a.fullName).join(', ')}`,
  addNote: 'Use this to keep track of references. No checks are carried out here, and applicants are not contacted.',
  fields: r => [
    ...(r ? [] : [PROPERTY, f('people', 'Applicants, one per line: name, email, phone', 'textarea', req)]),
    f('moveInDate', 'Move in date', 'date'),
    f('tenancyType', 'Tenancy type', 'select', {
      ...req,
      options: [
        ['ASSURED', 'Assured Tenancy'],
        ['AST', 'AST'],
      ],
    }),
    ...(r
      ? [
          ...r.applicants.map((a, i) =>
            f('a' + i, a.fullName, 'select', {
              ...req,
              options: [
                ...REF_OUTCOMES,
                ...(REF_OUTCOMES.some(([k]) => k === a.outcome) || !a.outcome ? [] : [[a.outcome, a.outcome]]),
              ],
            }),
          ),
          f('outcome', 'Decision', 'select', {
            options: [
              ['', 'Not decided'],
              ['accepted', 'Accepted'],
              ['declined', 'Declined'],
            ],
          }),
        ]
      : []),
  ],
  initial: { tenancyType: 'ASSURED' },
  read: r => ({
    moveInDate: day(r.moveInDate),
    tenancyType: r.tenancyType,
    outcome: r.outcome || '',
    ...Object.fromEntries(r.applicants.map((a, i) => ['a' + i, a.outcome || 'Pending Submission'])),
  }),
  write: (v, r) => ({
    moveInDate: v.moveInDate || null,
    tenancyType: v.tenancyType,
    ...(r
      ? { outcome: v.outcome || null, applicants: r.applicants.map((a, i) => ({ ...a, outcome: v['a' + i] })) }
      : {
          propertyId: +v.propertyId,
          applicants: v.people
            .split('\n')
            .map(l => l.split(',').map(x => x.trim()))
            .filter(l => l[0])
            .map(([fullName, email = '', phone = '']) => ({ fullName, email, phone })),
        }),
  }),
};
