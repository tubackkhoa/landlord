// A list of clauses or conditions to write, change and remove
export function ClauseList({ label, help, add, plain, value = [], set }) {
  const put = (i, k, x) => set(value.map((c, j) => (j === i ? { ...c, [k]: x } : c)));
  return (
    <div className="clauses">
      <b>{label}</b>
      <p className="muted">{help}</p>
      {value.map((c, i) => (
        <div key={i} className="clause">
          {!plain && (
            <input
              className="input"
              aria-label={`${label}: title`}
              placeholder="Title (optional)"
              value={c.title || ''}
              onChange={e => put(i, 'title', e.target.value)}
            />
          )}
          <textarea
            className="input"
            rows={2}
            aria-label={`${label}: text`}
            placeholder="Text"
            value={c.description || ''}
            onChange={e => put(i, 'description', e.target.value)}
          />
          <button type="button" className="btn ghost sm" onClick={() => set(value.filter((_, j) => j !== i))}>
            Remove
          </button>
        </div>
      ))}
      <button type="button" className="btn outline sm" onClick={() => set([...value, { description: '' }])}>
        {add}
      </button>
    </div>
  );
}
