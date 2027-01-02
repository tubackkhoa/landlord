// Logo, colours and layout of the agency's site, with a preview. Super admins only (server/agency/branding.js).
import { useState } from 'react';
import { contrast, DEFAULT_THEME, isColour, themeVars } from '../../shared/theme';
import { AgencyLogo, Button, Card } from '../components/ui';
import { api, site } from '../lib/api';
import { applyBranding } from '../lib/theme';

const PRESETS = [
  ['Standard', {}],
  ['Ocean', { brand: '#2f80ed', link: '#1b4f9c', menu: '#10243e' }],
  ['Forest', { brand: '#3f8f5b', link: '#24613a', menu: '#1d2f25' }],
  ['Plum', { brand: '#8e4fa8', link: '#6b2f86', menu: '#2c1f36' }],
  ['Sand', { brand: '#d9893b', link: '#8a4b10', menu: '#f6f1e9' }],
].map(([name, t]) => [name, { brand: DEFAULT_THEME.brand, link: DEFAULT_THEME.link, menu: DEFAULT_THEME.menu, ...t }]);
const COLOURS = [
  ['brand', 'Buttons and highlights'],
  ['link', 'Links and headings'],
  ['menu', 'Menu background'],
];
const toBase64 = file =>
  new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(new Error("We couldn't read that file"));
    r.readAsDataURL(file);
  });

function Colour({ label, value, onChange }) {
  const [text, setText] = useState(value),
    [last, setLast] = useState(value);
  if (last !== value) {
    setLast(value);
    setText(value);
  } // changed by a preset
  const typed = x => {
    setText(x);
    const c = x.startsWith('#') ? x : '#' + x;
    if (isColour(c)) {
      setLast(c);
      onChange(c);
    }
  };
  return (
    <div className="colour">
      <span>{label}</span>
      <input type="color" aria-label={label} value={value} onChange={e => onChange(e.target.value)} />
      <input
        className="input"
        aria-label={`${label}, colour code`}
        value={text}
        onChange={e => typed(e.target.value.trim())}
        onBlur={() => setText(value)}
        maxLength={7}
        spellCheck={false}
      />
    </div>
  );
}
const Choice = ({ label, name, options, value, onChange }) => (
  <fieldset className="choice">
    <legend>{label}</legend>
    {options.map(([k, l]) => (
      <label key={k} className={'choice-item' + (k === value ? ' active' : '')}>
        <input type="radio" name={name} checked={k === value} onChange={() => onChange(k)} /> {l}
      </label>
    ))}
  </fieldset>
);

const Preview = ({ theme, logo }) => (
  <div className={'look ' + theme.layout} style={themeVars(theme)} aria-hidden="true">
    <div className="look-menu">
      <span className="look-btn">New landlord</span>
      <span className="look-item active">Home</span>
      <span className="look-item">Landlords</span>
      <span className="look-item">Tenancies</span>
    </div>
    <div className="look-main">
      <div className="look-top">
        {logo ? (
          <img src={logo} alt="" className="avatar logo" />
        ) : (
          <span className="avatar initial">{[...site.agency.name][0]}</span>
        )}
      </div>
      <div className="look-card">
        <b>Tenancies</b>
        <p>
          Open <span className="look-link">12 High Street</span>
        </p>
        <span className="look-btn">Save changes</span>
      </div>
    </div>
  </div>
);

export function Appearance({ onSaved }) {
  const [theme, setTheme] = useState({ ...DEFAULT_THEME, ...site.agency.theme });
  const [logo, setLogo] = useState(undefined); // undefined: unchanged, null: remove, data URL: new
  const [state, setState] = useState({}); // { busy?, error?, saved? }
  const change = patch => {
    setTheme(t => ({ ...t, ...patch }));
    setState({});
  };
  const pick = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
      return setState({ error: 'The logo must be a PNG, JPG or WebP image' });
    if (file.size > 1024 * 1024) return setState({ error: 'The logo can be up to 1 MB' });
    try {
      setLogo(await toBase64(file));
      setState({});
    } catch (x) {
      setState({ error: x.message });
    }
  };
  const save = async () => {
    setState({ busy: true });
    try {
      Object.assign(
        site.agency,
        await api('/admin/branding', {
          method: 'PUT',
          body: { theme, ...(logo !== undefined && { logo: logo && logo.split(',')[1] }) },
        }),
      );
      applyBranding();
      setLogo(undefined);
      setState({ saved: true });
      onSaved();
    } catch (x) {
      setState({ error: x.message });
    }
  };
  const shown = logo === undefined ? site.agency.logo : logo;
  return (
    <div className="appearance">
      <Card title="Appearance">
        <p className="muted">
          Everyone sees this on {site.agency.name}'s site: agents, landlords, tenants and the sign-in page.
        </p>
        <h3>Logo</h3>
        <div className="logo-row">
          <span className="logo-box">
            {shown ? <img src={shown} alt="Current logo" className="avatar logo" /> : <AgencyLogo initial />}
          </span>
          <label className="btn outline sm file-btn">
            Upload logo
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pick} />
          </label>
          {(logo || (logo === undefined && site.agency.ownLogo)) && (
            <Button
              variant="ghost sm"
              onClick={() => {
                setLogo(logo && !site.agency.ownLogo ? undefined : null);
                setState({});
              }}
            >
              Remove
            </Button>
          )}
        </div>
        <p className="sub">PNG, JPG or WebP, up to 1 MB. Wide logos work too.</p>
        <h3>Colours</h3>
        <div className="presets">
          {PRESETS.map(([name, t]) => (
            <button key={name} type="button" onClick={() => change(t)}>
              <i style={{ background: t.menu }} />
              <i style={{ background: t.brand }} />
              <i style={{ background: t.link }} />
              {name}
            </button>
          ))}
        </div>
        {COLOURS.map(([k, label]) => (
          <Colour key={k} label={label} value={theme[k]} onChange={v => change({ [k]: v })} />
        ))}
        <p className="sub">
          Text turns light or dark by itself so it stays readable.
          {contrast(theme.link, '#ffffff') < 4.5 &&
            ' Your link colour is too pale for a white page, so links use a darker shade of it.'}
        </p>
        <h3>Layout</h3>
        <Choice
          label="Menu"
          name="layout"
          options={[
            ['side', 'On the left'],
            ['top', 'Across the top'],
          ]}
          value={theme.layout}
          onChange={layout => change({ layout })}
        />
        <Choice
          label="Corners"
          name="corners"
          options={[
            ['rounded', 'Rounded'],
            ['square', 'Square'],
          ]}
          value={theme.corners}
          onChange={corners => change({ corners })}
        />
        <p className="sub">On phones the menu always opens from a button.</p>
        {state.error && (
          <p className="error" role="alert">
            {state.error}
          </p>
        )}
        <div className="admin-actions">
          <Button disabled={state.busy} onClick={save}>
            {state.busy ? 'Saving…' : 'Save'}
          </Button>
          <Button variant="outline" onClick={() => change(DEFAULT_THEME)}>
            Use the standard look
          </Button>
          <span role="status">{state.saved && 'Saved. Visitors see it when they next load a page.'}</span>
        </div>
      </Card>
      <Card title="Preview">
        <Preview theme={theme} logo={shown} />
      </Card>
    </div>
  );
}
