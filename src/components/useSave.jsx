import { useState } from 'react';

// Runs a save and keeps its error message for display
export function useSave() {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async fn => {
    setErr('');
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (e) {
      setErr(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return {
    save,
    busy,
    error: err && (
      <p className="error" role="alert">
        {err}
      </p>
    ),
  };
}
