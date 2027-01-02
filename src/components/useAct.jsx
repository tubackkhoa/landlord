// Runs one change at a time, then reloads. Shows the server's message when it is refused, or a note when it worked.
import { useState } from 'react';

export function useAct(reload) {
  const [s, set] = useState({ busy: false, err: '', ok: '' });
  const act = async (fn, done) => {
    set({ busy: true, err: '', ok: '' });
    try {
      const r = await fn();
      set({ busy: false, err: '', ok: (typeof done === 'function' ? done(r) : done) || '' });
      reload?.();
      return true;
    } catch (e) {
      set({ busy: false, err: e.message, ok: '' });
      return false;
    }
  };
  return {
    act,
    busy: s.busy,
    message: (
      <>
        {s.err && (
          <p className="error" role="alert">
            {s.err}
          </p>
        )}
        {s.ok && (
          <p className="done" role="status">
            {s.ok}
          </p>
        )}
      </>
    ),
  };
}

export const sentTo = ({ results = [] }) => {
  const bad = results.filter(r => r.status === 'failed'),
    good = results.filter(r => r.status === 'sent');
  if (bad.length) throw new Error(`Not sent to ${bad.map(r => `${r.to} (${r.error})`).join(', ')}`);
  return `Sent to ${good.map(r => r.to).join(', ')}`;
};
