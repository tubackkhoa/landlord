// An agency's look: three colours, where the menu sits and the shape of corners. Used by the server (checks, emails) and the pages.
export const DEFAULT_THEME = { brand: '#62c6b5', link: '#1e3a78', menu: '#2b2b33', layout: 'side', corners: 'rounded' }; // the values in styles.css

export const LAYOUTS = ['side', 'top'],
  CORNERS = ['rounded', 'square'],
  COLOURS = ['brand', 'link', 'menu'];

export const isColour = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

const DARK = '#1f2a2a',
  WHITE = '#ffffff';
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, share) =>
  '#' +
  rgb(a)
    .map((x, i) =>
      Math.round(x + (rgb(b)[i] - x) * share)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const light = c => {
  const [r, g, b] = rgb(c).map(x => {
    x /= 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contrast = (a, b) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

export const textOn = bg => (contrast(bg, WHITE) > contrast(bg, DARK) ? WHITE : DARK);

// Links sit on white, so a pale colour is darkened until it can be read (WCAG AA)
export const readable = c => {
  let x = c;
  for (let i = 1; contrast(x, WHITE) < 4.5 && i <= 20; i++) x = mix(c, '#000000', i / 20);
  return x;
};

// -> CSS variables. No theme: none, so styles.css applies unchanged
export function themeVars(t) {
  if (!t) return {};
  const on = textOn(t.menu),
    active = mix(t.menu, on, 0.08),
    square = t.corners === 'square';
  return {
    '--teal': t.brand,
    '--teal-d': mix(t.brand, '#000000', 0.12),
    '--on-teal': textOn(t.brand),
    '--navy': readable(t.link),
    '--sidebar': t.menu,
    '--sidebar-active': active,
    '--sidebar-hover': mix(t.menu, on, 0.04),
    '--sidebar-line': mix(t.menu, on, 0.15),
    '--sidebar-text': mix(on, t.menu, 0.08),
    '--sidebar-muted': mix(on, t.menu, 0.15),
    '--sidebar-strong': on,
    '--nav-accent': contrast(t.brand, active) >= 3 ? t.brand : on,
    '--radius': square ? '2px' : '10px',
    '--radius-s': square ? '0px' : '6px',
  };
}
