import { AuthTop, Form, Modal } from '../components/ui';
import { api } from '../lib/api';

// The signed-in agent changes their own password (My settings and the agency admin page)
const FIELDS = [
  ['current', 'Current password'],
  ['password', 'New password (at least 10 characters)'],
  ['again', 'New password again'],
].map(([name, label]) => ({ name, label, type: 'password', required: true }));
const change = async v => {
  if (v.password !== v.again) throw new Error("The new passwords don't match");
  await api('/auth/password', { method: 'POST', body: { current: v.current, password: v.password } });
};

export function ChangePassword({ onClose, onDone }) {
  const submit = async v => {
    await change(v);
    onDone();
  };
  return (
    <Modal title="Change password" onClose={onClose}>
      <Form submitLabel="Change password" fields={FIELDS} onSubmit={submit} />
    </Modal>
  );
}

// Shown instead of the site until a password that someone else set (or a too short one) is replaced.
// `typed` is the password just used to sign in, so it isn't asked for twice.
export function ChooseNewPassword({ typed, onDone, onSignOut }) {
  return (
    <div className="auth-page">
      <AuthTop />
      <div className="card auth-card" style={{ maxWidth: 520 }}>
        <h1 className="auth-title">Choose your own password</h1>
        <p>
          Your current password is temporary or too short. Pick a new one that only you know, then you can carry on.
        </p>
        <Form
          submitLabel="Save and continue"
          initial={{ current: typed || '' }}
          fields={typed ? FIELDS.slice(1) : FIELDS}
          onSubmit={async v => {
            await change(v);
            await onDone();
          }}
        />
        <p style={{ marginBottom: 0 }}>
          <button type="button" className="link" onClick={onSignOut}>
            Sign out
          </button>
        </p>
      </div>
    </div>
  );
}
