// The agency's own contact and legal details (site.agency.details, set at /admin). Whatever is empty isn't shown.
import { FaCommentAlt, FaEnvelope, FaPhone, FaQuestionCircle } from 'react-icons/fa';
import { site } from '../lib/api';
import { Card } from './ui';

const details = () => site.agency.details || {};
const out = { target: '_blank', rel: 'noreferrer' };

export const hasContact = () => {
  const d = details();
  return !!(d.email || d.phone || d.helpUrl);
};

export function ContactLinks() {
  // at the bottom of the tenant and landlord menus
  const d = details();
  return (
    <>
      {d.feedbackUrl && (
        <a className="nav-item" href={d.feedbackUrl} {...out}>
          <FaCommentAlt /> Feedback
        </a>
      )}
      {d.email && (
        <a className="nav-item" href={`mailto:${d.email}`}>
          <FaEnvelope /> Contact us
        </a>
      )}
      {d.helpUrl && (
        <a className="nav-item" href={d.helpUrl} {...out}>
          <FaQuestionCircle /> Help centre
        </a>
      )}
    </>
  );
}

export function ContactCard() {
  const d = details();
  return (
    hasContact() && (
      <Card title="Need help?">
        <p>Contact {site.agency.name} with any questions.</p>
        {d.email && (
          <p className="contact-line">
            <FaEnvelope /> <a href={`mailto:${d.email}`}>{d.email}</a>
          </p>
        )}
        {d.phone && (
          <p className="contact-line">
            <FaPhone /> <a href={`tel:${d.phone.replace(/[^\d+]/g, '')}`}>{d.phone}</a>
          </p>
        )}
        {d.helpUrl && (
          <a className="btn outline" href={d.helpUrl} {...out}>
            View help articles
          </a>
        )}
      </Card>
    )
  );
}

export const FeedbackCard = () =>
  details().feedbackUrl && (
    <Card title="Feedback">
      <p>Tell {site.agency.name} how we're doing.</p>
      <a className="btn outline" href={details().feedbackUrl} {...out}>
        Give feedback
      </a>
    </Card>
  );

export function SiteFooter() {
  const d = details(),
    legal = [d.companyNumber && `Company number ${d.companyNumber}`, d.vatNumber && `VAT number ${d.vatNumber}`]
      .filter(Boolean)
      .join(' · ');
  return (
    <footer className="site-footer">
      {d.privacyUrl && (
        <p>
          <a href={d.privacyUrl} {...out}>
            Privacy policy
          </a>
        </p>
      )}
      <p>
        © {new Date().getFullYear()} {d.legalName || site.agency.name}
        {legal && ` · ${legal}`}
      </p>
      {d.regulation && <p className="site-regulation">{d.regulation}</p>}
    </footer>
  );
}
