import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSession, ROLE_HOME } from './session';
import { Button } from '../components/ui';

const OPTIONS = [['agent', "I'm an agent"], ['tenant', "I'm a tenant"], ['landlord', "I'm a landlord"]];

export default function SignIn() {
  const [role, setRole] = useState(null);
  const [err, setErr] = useState('');
  const { login } = useSession();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const go = async () => {
    try { const s = await login(role); nav(sp.get('next') || ROLE_HOME[s.role], { replace: true }); }
    catch (e) { setErr(e.message); }
  };
  return (
    <div className="auth-page">
      <div className="auth-top" />
      <div className="card auth-card">
        <h1 className="auth-title">Sign in to your account</h1>
        <p>First, tell us if you're an agent, tenant or a landlord</p>
        {OPTIONS.map(([k, label]) => (
          <label key={k} className={'role-option' + (role === k ? ' active' : '')}>
            <input type="radio" name="role" checked={role === k} onChange={() => setRole(k)} /> <span>{label}</span>
          </label>
        ))}
        {err && <p className="error">{err}</p>}
        <Button className="btn primary block" disabled={!role} onClick={go}>Continue</Button>
      </div>
    </div>
  );
}
