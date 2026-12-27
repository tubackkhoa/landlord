import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FaFacebook } from 'react-icons/fa';
import { FcGoogle } from 'react-icons/fc';
import { useSession, ROLE_HOME } from './session';
import { AuthTop, Button } from '../components/ui';
import { SiteFooter } from '../components/SiteInfo';
import { api } from '../lib/api';

const OPTIONS = [['agent', "I'm an agent"], ['tenant', "I'm a tenant"], ['landlord', "I'm a landlord"]];
const ICONS = { google: FcGoogle, facebook: FaFacebook };
const ERRORS = {
  no_account: role => `We couldn't find a ${role || 'matching'} account for that email address. Use the email your letting agent has for you, or ask them to update it.`,
  declined: () => "Your letting agent hasn't approved access for that email address. Please contact them.",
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
  const [cred, setCred] = useState({ username: '', password: '' });
  const { login } = useSession();
  const nav = useNavigate();
  useEffect(() => { api('/auth/providers').then(setProviders, () => setProviders([])); }, []);
  const next = sp.get('next') || '';
  const go = async e => {
    e.preventDefault(); setErr('');
    try { const s = await login(role, cred); nav(next || ROLE_HOME[s.role], { replace: true }); }
    catch (e) { setErr(e.message); }
  };
  const social = role === 'tenant' || role === 'landlord';
  return (
    <div className="auth-page">
      <AuthTop />
      <div className="card auth-card">
        <h1 className="auth-title">Sign in to your account</h1>
        <p>First, tell us if you're an agent, tenant or a landlord</p>
        {OPTIONS.map(([k, label]) => (
          <label key={k} className={'role-option' + (role === k ? ' active' : '')}>
            <input type="radio" name="role" checked={role === k} onChange={() => { setRole(k); setErr(''); }} /> <span>{label}</span>
          </label>
        ))}
        {sp.get('error') === 'pending' && role === sp.get('role') && <div className="auth-notice" role="status"><b>Request sent</b><br />We don't have a {role} record for that email address yet, so we've asked your letting agent to approve you. Once they have, sign in again the same way.</div>}
        {err && <p className="error" role="alert">{err}</p>}
        {!role && <Button className="btn primary block" disabled>Continue</Button>}
        {role === 'agent' && <form className="form" onSubmit={go}>
          <label>Email or username<input className="input" autoComplete="username" autoCapitalize="none" required autoFocus value={cred.username} onChange={e => setCred({ ...cred, username: e.target.value })} /></label>
          <label>Password<input className="input" type="password" autoComplete="current-password" required value={cred.password} onChange={e => setCred({ ...cred, password: e.target.value })} /></label>
          <Button className="btn primary block" type="submit">Sign in</Button>
        </form>}
        {social && providers?.map(p => {
          const Icon = ICONS[p.id];
          return <a key={p.id} className="btn outline block social-btn" href={`/api/auth/oauth/${p.id}/start?${new URLSearchParams({ role, next })}`}>{Icon && <Icon color={p.id === 'facebook' ? '#1877f2' : undefined} />} Continue with {p.name}</a>;
        })}
        {social && providers?.length === 0 && <p className="error">Social sign-in hasn't been set up yet.</p>}
        {social && providers?.length > 0 && <p className="social-note muted">Use the account with the email address your letting agent has for you.</p>}
      </div>
      <SiteFooter />
    </div>
  );
}
