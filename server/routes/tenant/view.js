// Everything the tenant portal shows about one tenancy (GET /me)
import { repo } from '../../core/db.js';
import { fail } from '../../core/http.js';
import { canPayOnline, paymentsOf } from '../../payments/payments.js';
import { documentsOf, GOV_GUIDE } from '../../tenancies/documents.js';
import {
  agreementOf,
  canSignNow,
  guideWaits,
  moveInPayment,
  nextStep,
  paymentDue,
  tenantSteps,
} from '../../tenancies/lifecycle.js';
import { sharesOf } from '../../tenancies/people.js';
import { STEPS } from './application.js';
import { capturedId, ep, ownRow, readState, records } from './state.js';

const pounds = m => (m?.amount ?? 0) / 100;

const address = a =>
  a && {
    line1: a.line1 ?? a.address1,
    line2: a.line2 ?? a.address2,
    line3: a.line3 ?? a.city,
    postcode: a.postcode,
    country: a.country,
  };

// Fields of the tenant's own row the portal needs (no date of birth, income or referencing data)
const ownTenant = t => ({
  id: t.id,
  stage: t.stage,
  email: t.email,
  rent: +t.rent || 0,
  holdingDeposit: +t.holdingDeposit || 0,
  securityDeposit: +t.securityDeposit || 0,
  contactDetails: t.contactDetails || {},
  payment: t.payment,
  needsGuarantor: !!t.needsGuarantor,
  guarantorName: t.guarantor?.name || null,
  allSigned: t.allSigned,
  signedAt: t.signedAt || null,
});
const listItem = (tenancy, ids) => {
  const m = tenancy.detail?.main || {},
    a = address(m.address || tenancy.property?.address) || {},
    own = ownRow(tenancy, ids);
  return {
    id: tenancy.id,
    tenant_id: own.id,
    stage: tenancy.tenancy.stage,
    address1: a.line1,
    address2: a.line2,
    address3: a.line3,
    postcode: a.postcode,
    start_date: tenancy.tenancy.startDate,
    end_date: tenancy.tenancy.tenancyEndDate ?? tenancy.tenancy.endDate,
  };
};

function fromRecords(tenancy, tid) {
  const d = tenancy.detail,
    m = d.main || {},
    raw = d.tenants.find(t => t.id === tid),
    tenant = ownTenant(raw),
    c = tenant.contactDetails;
  const signedUp = tenant.stage > 2; // past sign up, so the agent already has these steps
  const company = repo.kvGet('company') || {};
  const consultant = repo
    .all('agents')
    .find(a => [m.agentConsultantId, m.agentId].some(id => id != null && [+a.agent_id, +a.user_id].includes(+id)));
  const due = raw.moveInMonies?.amountOutstanding > 0,
    ownDue = paymentDue(tenancy, raw),
    pay = moveInPayment(tenancy),
    bank = company.bankAccount?.accountNumber ? company.bankAccount : null;
  return {
    tenant,
    status: {
      yourDetails: {
        completed: signedUp,
        latestDetails: { title: c.title, firstName: c.forename, lastName: c.surname, email: tenant.email },
      },
      tenancyDocuments: { completed: signedUp, hasTenancyGuide: !!m.tenancyGuide },
      tenancyGuide: { completed: signedUp },
      metadata: { completed: signedUp, isStudent: raw.isStudent },
      marketingPreferences: { completed: signedUp },
    },
    tenancy: {
      id: tenancy.id,
      stage: tenancy.tenancy.stage,
      address: address(m.address || tenancy.property?.address),
      tenancyType: m.tenancyType,
      monthlyRent: pounds(m.monthlyRentalAmount),
      coTenants: d.tenants
        .filter(t => t.id !== tid)
        .map(t => t.contactDetails?.fullname)
        .filter(Boolean),
    },
    summary: {
      tenancyId: tenancy.id,
      stage: tenancy.tenancy.stage,
      startDate: tenancy.tenancy.startDate,
      endDate: tenancy.tenancy.tenancyEndDate ?? tenancy.tenancy.endDate,
    },
    documents: [
      ...documentsOf(tenancy).map(f => ({
        id: f.fileId,
        type: f.type,
        kind: f.name,
        name: f.fileName,
        url: `/api/tenant/files/${f.fileId}?t=${tid}`,
      })),
      ...((d.files || []).some(f => f.type === 'guide')
        ? []
        : [{ id: 'gov', type: 'link', kind: 'Tenancy Guide', ...GOV_GUIDE }]),
    ],
    steps: tenantSteps(tenancy),
    next: nextStep(tenancy, raw),
    guideToSign: guideWaits(tenancy, raw) ? tenancy.detail.guideRevision.fileId : null,
    rentShare: sharesOf(tenancy)[tid],
    canSign: canSignNow(tenancy) && !raw.allSigned,
    waitingForAgreement: tenancy.tenancy.stage === 5 && !agreementOf(tenancy),
    moveInMonies: ownDue
      ? {
          shouldPay: true,
          online: canPayOnline(tenancy, raw),
          processing: paymentsOf(tenancy.id).some(x => x.mode === 'live' && x.status === 'processing'),
          amountOutstanding: pay.total,
          parts: pay,
          openBankingDetails: {
            accountName: bank?.accountName || null,
            accountNumber: bank?.accountNumber,
            sortCode: bank?.accountSortCode,
            paymentReference: m.standingOrderReference,
          },
        }
      : {
          shouldPay: due,
          amountOutstanding: due ? raw.moveInMonies.amountOutstanding : 0,
          openBankingDetails: { accountName: null, paymentReference: raw.payment?.moveinMoniesReference },
        },
    agent: { companyName: company.name, contactDetails: { fullname: consultant?.fullname } },
    deposit: d.deposit && {
      type: d.deposit.type,
      amount: d.deposit.amount,
      provider: d.deposit.provider,
      holder: d.deposit.holder,
    },
    actions: [],
    marketing: { email: false, sms: false, phone: false },
  };
}

function fromCapture() {
  const t = ep('GET /api/v2/tenant/:n'),
    y = ep('GET /api/v2/tenant/:n/tenancy') || {};
  return {
    tenant: ownTenant(t),
    status: ep('GET /api/v2/tenant/:n/tenancy-application/status') || {},
    tenancy: {
      id: y.id,
      stage: t.stage,
      address: y.address,
      tenancyType: y.tenancyType,
      monthlyRent: pounds(y.monthlyRentalAmount),
      coTenants: (y.tenants || []).filter(x => x.id !== t.id).map(x => x.name),
    },
    summary: ep('GET /api/v2/tenant/:n/tenancy-summary'),
    documents: [],
    steps: Object.keys(STEPS).filter(k => !['tenancyDocuments', 'tenancyGuide'].includes(k)),
    canSign: false,
    moveInMonies: ep('GET /api/v2/tenant/:n/move-in-monies/status'),
    agent: ep('GET /api/v2/tenant/:n/agent'),
    deposit: ep('GET /api/v2/tenancy/:n/depositinfo'),
    actions: ep('GET /api/v2/tenant/:n/actions')?.actions || [],
    marketing: ep('GET /api/v2/tenant/:n/tenancy-application/marketing-preferences'),
  };
}

export function me(req) {
  const s = readState(req),
    rows = records(req),
    row = rows.find(x => ownRow(x, [req.tid]));
  const isCaptured = !row && req.tid === capturedId();
  if (!isCaptured && !row) fail(404, 'tenancy not found');
  const out = structuredClone(isCaptured ? fromCapture() : fromRecords(row, req.tid));
  // the record wins, so a phone number corrected by the agent shows here too
  const phoneNow =
    (row ? ownRow(row, [req.tid]).contactDetails?.phone : null) || s.phone || out.tenant.contactDetails.phone || '';
  out.tenant.contactDetails = { ...out.tenant.contactDetails, phone: phoneNow };
  for (const [k, v] of Object.entries(s.application || {}))
    out.status[k] = { ...out.status[k], completed: true, latestDetails: { ...out.status[k]?.latestDetails, ...v } };
  const list = rows.map(x => listItem(x, req.user.tenantIds));
  if (isCaptured && !row)
    list.unshift(
      ...(ep('POST /api/v2/bridge/get_all_user_tenancys')?.data || []).map(x => ({
        id: +x.id,
        tenant_id: +x.tenant_id,
        stage: +x.stage,
        address1: x.address1,
        address2: x.address2,
        address3: x.address3,
        postcode: x.postcode,
        start_date: x.start_date,
        end_date: x.end_date,
      })),
    );
  const {
      guarantor: g = null,
      deleteRequestedAt = null,
      application = {},
      references: r0 = {},
      opened = [],
      moveInTasks = [],
    } = s,
    references = Object.fromEntries(
      ['files', 'answers', 'submittedAt', 'note', 'passedAt', 'rejectedAt'].filter(k => r0[k]).map(k => [k, r0[k]]),
    ); // the agent's checks and what referees wrote stay with the agent
  const actions = [...out.actions];
  if (out.next) actions.push(out.next);
  else if (isCaptured && out.steps.some(k => !out.status[k]?.completed))
    actions.push({ title: 'Complete your tenancy application', to: `/tenant-application-preview/${req.tid}` });
  if (out.moveInMonies?.shouldPay && out.next?.key !== 'pay')
    actions.push({ title: 'Pay your move in monies', to: `/tenant_contract_signed/${req.tid}` });
  if (!phoneNow) actions.push({ title: 'Add your phone number', to: '/settings' });
  if (out.tenant.needsGuarantor && !out.tenant.guarantorName && !g)
    actions.push({ title: 'Provide a guarantor', to: `/provide-guarantor/${req.tid}` });
  return {
    ...out,
    actions,
    tenancies: list,
    marketing: s.marketing || out.marketing,
    state: { guarantor: g, deleteRequestedAt, application, references, opened, moveInTasks },
  };
}
