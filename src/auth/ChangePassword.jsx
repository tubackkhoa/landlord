import { Form, Modal } from '../components/ui';
import { api } from '../lib/api';

// The signed-in agent changes their own password (My settings and the agency admin page)
const FIELDS = [['current', 'Current password'], ['password', 'New password (at least 10 characters)'], ['again', 'New password again']].map(([name, label]) => ({ name, label, type: 'password', required: true }));
export function ChangePassword({ onClose, onDone }) {
  const submit = async v => {
    if (v.password !== v.again) throw new Error("The new passwords don't match");
    await api('/auth/password', { method: 'POST', body: { current: v.current, password: v.password } }); onDone();
  };
  return <Modal title="Change password" onClose={onClose}><Form submitLabel="Change password" fields={FIELDS} onSubmit={submit} /></Modal>;
}
