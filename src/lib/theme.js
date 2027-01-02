// Puts the agency's theme and logo on the page. Runs before the first render, so the standard colours never flash.
import { textOn, themeVars } from '../../shared/theme';
import { site } from './api';

let applied = [];

export function applyBranding() {
  const { theme, logo, name } = site.agency || {},
    el = document.documentElement,
    vars = themeVars(theme);
  for (const k of applied) el.style.removeProperty(k);
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
  applied = Object.keys(vars);
  el.dataset.nav = theme?.layout || 'side';
  const bg = vars['--navy'] || '#1e3a78',
    letter = [...(name || 'S')][0].replace(/[&<>]/g, '');
  document.querySelector('link[rel=icon]').href =
    logo ||
    'data:image/svg+xml,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="${bg}"/><text x="16" y="23" font-family="sans-serif" font-size="20" font-weight="700" text-anchor="middle" fill="${textOn(bg)}">${letter}</text></svg>`,
      );
}
