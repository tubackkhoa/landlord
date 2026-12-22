import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FaFacebook } from 'react-icons/fa';
import { FcGoogle } from 'react-icons/fc';
import { useSession, ROLE_HOME } from './session';
import { Button } from '../components/ui';
import { api } from '../lib/api';

const OPTIONS = [['agent', "I'm an agent"], ['tenant', "I'm a tenant"], ['landlord', "I'm a landlord"]];
const ICONS = { google: FcGoogle, facebook: FaFacebook };
const ERRORS = {
  no_account: role => `We couldn't find a ${role || 'matching'} account for that email address. Use the email your letting agent has for you, or ask them to update it.`,
  no_email: () => "That account didn't share a verified email address, so we can't match it to your record.",
  cancelled: () => 'Sign-in was cancelled.',
  expired: () => 'That sign-in attempt expired. Please try again.',
  unavailable: () => "That sign-in method isn't available.",
  failed: () => 'Something went wrong while signing in. Please try again.',
};

export default function SignIn() {
  const [sp] = useSearchParams();
  const [role, setRole] = useState(OPTIONS.some(([k]) => k === sp.get('role')) ? sp.get('role') : null);
  const [err, setErr] = useState(ERRORS[sp.get('error')]?.(sp.get('role')) || '');
  const [providers, setProviders] = useState(null);
  const { login } = useSession();
  const nav = useNavigate();
  useEffect(() => { api('/auth/providers').then(setProviders, () => setProviders([])); }, []);
  const next = sp.get('next') || '';
  const go = async () => {
    try { const s = await login(role); nav(next || ROLE_HOME[s.role], { replace: true }); }
    catch (e) { setErr(e.message); }
  };
  const social = role === 'tenant' || role === 'landlord';
  return (
    <div className="auth-page">
      <div className="auth-top" />
      <div className="card auth-card">
        <h1 className="auth-title">Sign in to your account</h1>
        <p>First, tell us if you're an agent, tenant or a landlord</p>
        {OPTIONS.map(([k, label]) => (
          <label key={k} className={'role-option' + (role === k ? ' active' : '')}>
            <input type="radio" name="role" checked={role === k} onChange={() => { setRole(k); setErr(''); }} /> <span>{label}</span>
          </label>
        ))}
        {err && <p className="error" role="alert">{err}</p>}
        {!social && <Button className="btn primary block" disabled={!role} onClick={go}>Continue</Button>}
        {social && providers?.map(p => {
          const Icon = ICONS[p.id];
          return <a key={p.id} className="btn outline block social-btn" href={`/api/auth/oauth/${p.id}/start?${new URLSearchParams({ role, next })}`}>{Icon && <Icon color={p.id === 'facebook' ? '#1877f2' : undefined} />} Continue with {p.name}</a>;
        })}
        {social && providers?.length === 0 && <p className="error">Social sign-in hasn't been set up yet.</p>}
        {social && providers?.length > 0 && <p className="social-note muted">Use the account with the email address your letting agent has for you.</p>}
      </div>
    </div>
  );
}
