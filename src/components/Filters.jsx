// The filter panel above a list. filters: [{ name, label, options: [[value, label]] | type: 'range' | 'yesno' }]. Answers with ?f_... values (server/records/filters.js).
import { useState } from 'react';
import { Button } from './ui';

export function Filters({ filters, value, onChange }) {
  const [open, setOpen] = useState(false),
    [v, setV] = useState(value),
    count = Object.values(value).filter(Boolean).length;
  const set = (k, x) => setV(o => ({ ...o, [k]: x })),
    apply = x => {
      onChange(Object.fromEntries(Object.entries(x).filter(([, y]) => y)));
      setOpen(false);
    };
  const date = (k, label) => (
    <label>
      <span>{label}</span>
      <input
        className="input"
        type="date"
        aria-label={label}
        value={v[k] || ''}
        onChange={e => set(k, e.target.value)}
      />
    </label>
  );
  return (
    <div className="filters">
      <Button
        variant="outline"
        aria-expanded={open}
        onClick={() => {
          setV(value);
          setOpen(!open);
        }}
      >
        Filter{count ? ` (${count})` : ''}
      </Button>
      {open && (
        <form
          className="filter-panel"
          onSubmit={e => {
            e.preventDefault();
            apply(v);
          }}
        >
          {filters.map(f => (
            <fieldset key={f.name}>
              <legend>{f.label}</legend>
              {f.type === 'range' ? (
                <div className="filter-dates">
                  {date('f_' + f.name + 'From', 'From')}
                  {date('f_' + f.name + 'To', 'To')}
                </div>
              ) : f.type === 'yesno' ? (
                <select
                  className="input"
                  aria-label={f.label}
                  value={v['f_' + f.name] || ''}
                  onChange={e => set('f_' + f.name, e.target.value)}
                >
                  <option value="">All</option>
                  <option value="yes">{f.yes || 'Yes'}</option>
                  <option value="no">{f.no || 'No'}</option>
                </select>
              ) : (
                <div className="filter-checks">
                  {f.options.map(([k, label]) => {
                    const all = (v['f_' + f.name] || '').split(',').filter(Boolean),
                      on = all.includes(String(k));
                    return (
                      <label key={k} className="check">
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() =>
                            set('f_' + f.name, (on ? all.filter(x => x !== String(k)) : [...all, String(k)]).join(','))
                          }
                        />{' '}
                        {label}
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>
          ))}
          <div className="actions">
            <Button type="submit">Apply</Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setV({});
                apply({});
              }}
            >
              Reset
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
