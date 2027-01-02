import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { SiteFooter } from '../components/SiteInfo';
import { AuthTop, Form } from '../components/ui';
import { api } from '../lib/api';
import { ROLE_HOME, useSession } from './session';

// Opened from the emailed link: a tenant or landlord chooses a password and is signed in
const FIELDS = [
  ['password', 'New password (at least 10 characters)'],
  ['again', 'New password again'],
].map(([name, label]) => ({ name, label, type: 'password', required: true }));

export default function SetPassword() {
  const [sp] = useSearchParams(),
    { refresh } = useSession(),
    nav = useNavigate();
  const save = async v => {
    if (v.password !== v.again) throw new Error("The passwords don't match");
    const s = await api('/auth/set-password', {
      method: 'POST',
      body: { token: sp.get('token'), password: v.password },
    });
    await refresh();
    nav(ROLE_HOME[s.role], { replace: true });
  };
  return (
    <div className="auth-page">
      <AuthTop />
      <div className="card auth-card" style={{ maxWidth: 520 }}>
        <h1 className="auth-title">Choose your password</h1>
        <Form submitLabel="Save and sign in" fields={FIELDS} onSubmit={save} />
        <p style={{ margin: '16px 0 0', fontSize: 16 }}>
          <Link to="/sign-in">Back to sign in</Link>
        </p>
      </div>
      <SiteFooter />
    </div>
  );
}
