// The text of every email this site sends. Every attempt about a tenancy is kept in its detail.emails (log.js).
import { PLATFORM_NAME } from '../../shared/platform.js';
import { textOn } from '../../shared/theme.js';
import { theme } from '../agency/branding.js';
import { agency, origin, repo } from '../core/db.js';
import { pounds } from '../core/format.js';
import { GOV_GUIDE } from '../tenancies/documents.js';

export const SETTINGS_PAGE = '/company/main/agent-manage-company/integrations';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const addressOf = t => {
  const a = t.property.address;
  return [a.address1, a.address2, a.city, a.postcode].filter(Boolean).join(', ');
};
const day = d =>
  new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const greeting = x => `Dear ${x.contactDetails?.forename || x.contactDetails?.fullname || 'tenant'},`;
export const sender = () => {
  const company = repo.kvGet('company') || {},
    name = company.name || 'Your letting agent';
  return {
    company,
    name,
    agency: `${name} via ${PLATFORM_NAME}`,
    end: `If you weren't expecting this email, please contact ${name}${company.phone ? ` on ${company.phone}` : ''}.`,
  };
};

// The first email: what was agreed, the documents the law says a tenant must have, and how to start
export function inviteMessage(tenancy, tenant, { attachments, linked }) {
  const { company, name, agency, end } = sender(),
    address = addressOf(tenancy),
    d = tenancy.detail || {},
    rent = (d.main?.monthlyRentalAmount?.amount ?? 0) / 100,
    all = [...attachments, ...linked],
    list = l => l.map(x => x.name).join(', ');
  return letter({
    agency,
    company,
    to: tenant.email,
    subject: `Your tenancy at ${address}`,
    link: `${origin()}/#/sign-in?role=tenant`,
    label: 'Sign in and start',
    end,
    attachments,
    lines: [
      greeting(tenant),
      `${name} has added you to the tenancy at ${address}, starting on ${day(tenancy.tenancy.startDate)}. The rent is ${pounds(rent)} a month${d.deposit?.amount > 0 ? ` and the deposit is ${pounds(d.deposit.amount)}` : ''}. If anything here is wrong, tell ${name} before you go on.`,
      ...(attachments.length ? [`Attached: ${list(attachments)}. Please read and keep them.`] : []),
      ...(linked.length ? [`Too large to attach, so open them in your account: ${list(linked)}.`] : []),
      ...(all.some(x => x.type === 'guide')
        ? []
        : [
            {
              text: 'Your rights and duties as a tenant are explained in the government guide',
              label: GOV_GUIDE.name,
              url: GOV_GUIDE.url,
            },
          ]),
      `Next, sign in to your ${PLATFORM_NAME} account and complete your application. Use this email address: ${tenant.email}. You can choose a password the first time, or continue with Google.`,
    ],
  });
}

// Later emails: the one thing this tenant has to do now (nextStep in tenancies/lifecycle.js)
export function nextStepMessage(tenancy, tenant, step) {
  const { company, agency, end } = sender(),
    address = addressOf(tenancy);
  return letter({
    agency,
    company,
    to: tenant.email,
    subject: `${step.title}: ${address}`,
    link: `${origin()}/#/sign-in?${new URLSearchParams({ role: 'tenant', next: step.to })}`,
    label: 'Sign in and continue',
    end,
    lines: [
      greeting(tenant),
      `The next step for your tenancy at ${address}: ${step.title[0].toLowerCase()}${step.title.slice(1)}. ${step.text}`,
      `Sign in to your ${PLATFORM_NAME} account with this email address: ${tenant.email}`,
    ],
  });
}
const signIn = (role, next) => `${origin()}/#/sign-in?${new URLSearchParams({ role, next })}`;
const landlordMessage = (l, subject, text, next) => {
  const { company, agency, end } = sender();
  return letter({
    agency,
    company,
    to: l.email,
    subject,
    link: signIn('landlord', next),
    label: 'Read and sign',
    end,
    lines: [
      `Dear ${l.name},`,
      text,
      `Sign in to your ${PLATFORM_NAME} account with this email address: ${l.email}. You can choose a password the first time, or continue with Google.`,
    ],
  });
};

export const landlordAgreementMessage = (t, l) =>
  landlordMessage(
    l,
    `Sign the tenancy agreement: ${addressOf(t)}`,
    `The tenancy agreement for ${addressOf(t)}, starting on ${day(t.tenancy.startDate)}, is ready for you to read and sign.`,
    `/landlord-hub/sign/${t.id}`,
  );

export const termsMessage = (x, l) =>
  landlordMessage(
    l,
    `Terms of Business: ${x.address}`,
    `${sender().name} has sent you Terms of Business for ${x.address} to read and sign.`,
    `/landlord-hub/terms/${x.id}`,
  );

export function agencyMessage(to, subject, line, page) {
  const company = repo.kvGet('company') || {};
  return letter({
    agency: PLATFORM_NAME,
    company: {},
    to,
    subject,
    link: signIn('agent', page),
    label: 'Open',
    lines: [line],
    end: `Sent to ${company.name || 'your agency'} by ${PLATFORM_NAME}. To send these to another address, change the tenancy contact email under Manage branch > Company details.`,
  });
}

function letter({ agency, company, to, subject, lines, link, label, end, attachments }) {
  const button = theme()?.brand || '#0b7a75';
  return {
    fromName: agency,
    to,
    subject: subject.replace(/\s+/g, ' '),
    replyTo: company.email,
    attachments,
    text: [...lines.map(l => (l.url ? `${l.text}: ${l.url}` : l)), link, end].join('\n\n'),
    html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#222">${lines.map(l => `<p>${l.url ? `${esc(l.text)}: <a href="${esc(l.url)}">${esc(l.label)}</a>` : esc(l)}</p>`).join('')}<p><a href="${esc(link)}" style="display:inline-block;padding:10px 18px;background:${button};color:${textOn(button)};border-radius:6px;text-decoration:none">${esc(label)}</a></p><p style="color:#666">${esc(end)}</p></div>`,
  };
}

// The token comes after the #, so it never reaches a server log
export function passwordLinkMessage(user, token, minutes) {
  const company = repo.kvGet('company') || {};
  return letter({
    agency: PLATFORM_NAME,
    company,
    to: user.email,
    subject: `Choose your password for ${PLATFORM_NAME}`,
    link: `${origin()}/#/set-password?token=${token}`,
    label: 'Choose a password',
    lines: [
      `Dear ${user.firstName || user.name},`,
      `Use the button below to choose a password for your ${PLATFORM_NAME} account. The link works once, for ${minutes} minutes.`,
    ],
    end: "If you didn't ask for this, you can ignore this email. Nothing changes until the link is used.",
  });
}

export function applicationMessage(a, link) {
  const company = repo.kvGet('company') || {},
    agency = company.name || 'Your letting agent',
    address = [
      a.propertyAddress?.line1,
      a.propertyAddress?.line2,
      a.propertyAddress?.line3,
      a.propertyAddress?.postcode,
    ]
      .filter(Boolean)
      .join(', ');
  return letter({
    agency,
    company,
    to: a.applicantEmail,
    subject: `Your application for ${address}`,
    link,
    label: 'Open the form',
    lines: [
      `Dear ${a.applicantName},`,
      `Thank you for your interest in ${address}. ${agency} would like you to fill in a short application form.`,
    ],
    end: `If you weren't expecting this email, please ignore it${company.phone ? ` or call ${agency} on ${company.phone}` : ''}.`,
  });
}

export const testMessage = () => {
  const name = repo.kvGet('company')?.name || agency().name,
    text = `Gmail is connected. ${name} can now email tenants from this address.`;
  return { fromName: name, subject: 'Test email: Gmail is connected', text, html: `<p>${esc(text)}</p>` };
};
const toTenant = (t, x, subject, lines, link, label, attachments) => {
  const { company, agency, end } = sender();
  return letter({
    agency,
    company,
    to: x.email,
    subject: `${subject}: ${addressOf(t)}`,
    link,
    label,
    end,
    attachments,
    lines: [greeting(x), ...lines],
  });
};

export const cancelMessage = (t, x) => {
  const { company, name } = sender();
  return toTenant(
    t,
    x,
    'Your tenancy will not go ahead',
    [
      `The tenancy at ${addressOf(t)}, planned from ${day(t.tenancy.startDate)}, has been cancelled. You don't have to do anything else in your account.`,
      `Do you have questions, for example about a holding deposit? Please contact ${name}${company.phone ? ` on ${company.phone}` : ''}.`,
    ],
    `${origin()}/#/sign-in?role=tenant`,
    'Open your account',
  );
};

export const guarantorMessage = (t, x) =>
  toTenant(
    t,
    x,
    'Please suggest a guarantor',
    [
      'Your agent needs a guarantor for your tenancy: someone who pays the rent if you cannot. Please send their details in your account.',
    ],
    signIn('tenant', `/provide-guarantor/${x.id}`),
    'Add a guarantor',
  );

export const guideMessage = (t, x, attachments) =>
  toTenant(
    t,
    x,
    'Your Tenancy Guide has changed',
    ['Your agent has changed the Tenancy Guide. Please read the new version and sign it.'],
    signIn('tenant', `/tenant/${x.id}/guide`),
    'Read and sign',
    attachments,
  );

export function refereeMessage(kind, { to, name }, tenant, answers, token) {
  const { company, name: agencyName, agency, end } = sender(),
    who = tenant.contactDetails?.fullname;
  return letter({
    agency,
    company,
    to,
    subject: `Reference for ${who}`,
    link: `${origin()}/#/referee/${token}`,
    label: 'Fill in the form',
    end,
    lines: [
      `Dear ${name},`,
      kind === 'landlord'
        ? `${who} wants to rent a home through ${agencyName} and named you as the landlord or agent of ${answers.currentAddress || 'their current home'}.`
        : `${who} wants to rent a home through ${agencyName} and named you as their employer.`,
      'They agreed that we may ask you. Please answer a few short questions; it takes about 2 minutes.',
    ],
  });
}

export const offerMessage = (t, l, file) => ({
  ...landlordMessage(
    l,
    `An offer for your property: ${addressOf(t)}`,
    `We have received an offer for ${addressOf(t)}, starting on ${day(t.tenancy.startDate)}. Please read the attached notice and tell us whether you accept it.`,
    `/landlord-hub/offer/${t.id}`,
  ),
  attachments: [file],
});

export const reportMessage = (t, l, file, signOff) => ({
  ...landlordMessage(
    l,
    `Reference report: ${addressOf(t)}`,
    `Attached is the reference report of the tenants for ${addressOf(t)}. ${signOff ? 'Please read it and approve the tenants in your account.' : 'You can read it at any time in your account. You do not have to do anything.'}`,
    `/landlord-hub/report/${t.id}`,
  ),
  attachments: [file],
});
