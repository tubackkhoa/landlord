// How one agency's site looks: its theme (shared/theme.js), logo, and contact and legal details, kept in the agency's own database.
import { COLOURS, CORNERS, DEFAULT_THEME, isColour, LAYOUTS } from '../../shared/theme.js';
import { log } from '../core/audit.js';
import { agency, db } from '../core/db.js';
import { fail } from '../core/http.js';

const MAX_LOGO = 1024 * 1024;

// By content, not by name. No SVG: it can carry scripts
const imageType = b =>
  b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    ? 'image/png'
    : b.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
      ? 'image/jpeg'
      : b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'
        ? 'image/webp'
        : null;
const row = () =>
  db.prepare('SELECT theme, details, version, logo IS NOT NULL AS has_logo FROM branding WHERE id = 1').get();

export const theme = () => {
  const t = row()?.theme;
  return t ? JSON.parse(t) : null;
};

export function branding() {
  const r = row(); // the version makes a new logo show at once although browsers keep the old one
  return {
    theme: r?.theme ? JSON.parse(r.theme) : null,
    logo: r?.has_logo ? `/api/logo?v=${r.version}` : agency().logo,
    ownLogo: !!r?.has_logo,
    details: r?.details ? JSON.parse(r.details) : null,
  };
}

export function sendLogo(req, res) {
  // public: the sign-in page shows it
  const r = db.prepare('SELECT logo, mime FROM branding WHERE id = 1 AND logo IS NOT NULL').get();
  if (!r) return res.status(404).json({ error: 'not found' });
  res.set({
    'content-type': r.mime,
    'x-content-type-options': 'nosniff',
    'cache-control': 'public, max-age=31536000, immutable',
  });
  res.send(Buffer.from(r.logo));
}

function checkTheme(t) {
  if (t === null) return null;
  if (typeof t !== 'object' || Array.isArray(t)) fail(400, 'Theme is not valid');
  const n = {};
  for (const k of COLOURS) n[k] = isColour(t[k]) ? t[k].toLowerCase() : fail(400, 'Choose a valid colour');
  n.layout = LAYOUTS.includes(t.layout) ? t.layout : fail(400, 'Menu position is not valid');
  n.corners = CORNERS.includes(t.corners) ? t.corners : fail(400, 'Corner style is not valid');
  return Object.keys(DEFAULT_THEME).every(k => n[k] === DEFAULT_THEME[k]) ? null : n;
}

function checkLogo(data) {
  if (data === null) return { logo: null, mime: null };
  const logo = Buffer.from(typeof data === 'string' ? data : '', 'base64');
  if (logo.length > MAX_LOGO) fail(400, 'The logo can be up to 1 MB');
  return { logo, mime: imageType(logo) || fail(400, 'The logo must be a PNG, JPG or WebP image') };
}

// theme: the whole theme, or null for the standard look. logo: base64, or null to remove. Whatever is left out stays
export function saveBranding(body, user) {
  const b = body && typeof body === 'object' ? body : {};
  if (!('theme' in b) && !('logo' in b)) fail(400, 'Nothing to change');
  const t = 'theme' in b && checkTheme(b.theme),
    l = 'logo' in b && checkLogo(b.logo);
  db.prepare('INSERT OR IGNORE INTO branding (id, version) VALUES (1, 0)').run();
  if ('theme' in b) db.prepare('UPDATE branding SET theme = ? WHERE id = 1').run(t && JSON.stringify(t));
  if (l) db.prepare('UPDATE branding SET logo = ?, mime = ?, version = version + 1 WHERE id = 1').run(l.logo, l.mime);
  log(user, 'changed the look of the site', '', {
    detail: [
      'theme' in b && (t ? 'colours and layout' : 'standard colours and layout'),
      l && (l.logo ? 'new logo' : 'logo removed'),
    ]
      .filter(Boolean)
      .join(', '),
    admin: true,
  });
  return branding();
}

// ---- Contact and legal details. Public: the sign-in page shows them ----
const DETAILS = {
  legalName: 'Registered company name',
  companyNumber: 'Company number',
  vatNumber: 'VAT number',
  regulation: 'Regulatory statement',
  privacyUrl: 'Privacy policy link',
  email: 'Contact email',
  phone: 'Contact phone',
  helpUrl: 'Help page link',
  feedbackUrl: 'Feedback form link',
};
const webLink = s => {
  try {
    return ['https:', 'http:'].includes(new URL(s).protocol);
  } catch {
    return false;
  }
};

export function saveDetails(body, user) {
  const n = {};
  for (const [k, label] of Object.entries(DETAILS)) {
    const v = body?.[k] ?? '';
    if (typeof v !== 'string') fail(400, `${label} is not valid`);
    const s = k === 'regulation' ? v.trim() : v.replace(/\s+/g, ' ').trim();
    if (!s) continue;
    if (s.length > (k === 'regulation' ? 1500 : 300)) fail(400, `${label} is too long`);
    if (k.endsWith('Url') && !webLink(s)) fail(400, `${label} must start with https://`);
    if (k === 'email' && !/^[^\s@<>,;?&]+@[^\s@<>,;?&]+\.[^\s@<>,;?&]+$/.test(s))
      fail(400, `${label} is not a valid email address`);
    if (k === 'phone' && !/^\+?[\d\s()-]{5,30}$/.test(s)) fail(400, `${label} is not a valid phone number`);
    n[k] = s;
  }
  db.prepare('INSERT OR IGNORE INTO branding (id, version) VALUES (1, 0)').run();
  db.prepare('UPDATE branding SET details = ? WHERE id = 1').run(JSON.stringify(n));
  log(user, 'changed the site details', '', { admin: true });
  return branding();
}
