import { FaFacebook } from 'react-icons/fa';
import { FcGoogle } from 'react-icons/fc';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SiteFooter } from '../components/SiteInfo';
import { AuthTop, Button } from '../components/ui';
import { api } from '../lib/api';
import { ROLE_HOME, useSession } from './session';

const OPTIONS = [
  ['agent', "I'm an agent"],
  ['tenant', "I'm a tenant"],
  ['landlord', "I'm a landlord"],
];
const ICONS = { google: FcGoogle, facebook: FaFacebook };
const ERRORS = {
  no_account: role =>
    `We couldn't find a ${role || 'matching'} account for that email address. Use the email your letting agent has for you, or ask them to update it.`,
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
  const [forgot, setForgot] = useState(false); // tenants and landlords: asking for a link to choose a password
  const [sentTo, setSentTo] = useState('');
  const { login } = useSession();
  const nav = useNavigate();
  useEffect(() => {
    api('/auth/providers').then(setProviders, () => setProviders([]));
  }, []);
  const next = sp.get('next') || '';
  const go = async e => {
    e.preventDefault();
    setErr('');
    try {
      const s = await login(role, cred);
      nav(next || ROLE_HOME[s.role], { replace: true });
    } catch (e) {
      setErr(e.message);
    }
  };
  const askLink = async e => {
    e.preventDefault();
    setErr('');
    try {
      await api('/auth/password-link', { method: 'POST', body: { role, email: cred.username } });
      setSentTo(cred.username.trim());
    } catch (e) {
      setErr(e.message);
    }
  };
  const show = asking => {
    setForgot(asking);
    setSentTo('');
    setErr('');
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
            <input
              type="radio"
              name="role"
              checked={role === k}
              onChange={() => {
                setRole(k);
                show(false);
              }}
            />{' '}
            <span>{label}</span>
          </label>
        ))}
        {sp.get('error') === 'pending' && role === sp.get('role') && (
          <div className="auth-notice" role="status">
            <b>Request sent</b>
            <br />
            We don't have a {role} record for that email address yet, so we've asked your letting agent to approve you.
            Once they have, sign in again the same way.
          </div>
        )}
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
        {!role && (
          <Button className="btn primary block" disabled>
            Continue
          </Button>
        )}
        {role === 'agent' && !forgot && (
          <form className="form" onSubmit={go}>
            <label>
              Email or username
              <input
                className="input"
                autoComplete="username"
                autoCapitalize="none"
                required
                autoFocus
                value={cred.username}
                onChange={e => setCred({ ...cred, username: e.target.value })}
              />
            </label>
            <label>
              Password
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                required
                value={cred.password}
                onChange={e => setCred({ ...cred, password: e.target.value })}
              />
            </label>
            <Button className="btn primary block" type="submit">
              Sign in
            </Button>
            <button type="button" className="link" onClick={() => show(true)}>
              Forgot your password?
            </button>
          </form>
        )}
        {social && !forgot && (
          <form key={role} className="form" onSubmit={go}>
            <label>
              Email
              <input
                className="input"
                type="email"
                autoComplete="username"
                required
                value={cred.username}
                onChange={e => setCred({ ...cred, username: e.target.value })}
              />
            </label>
            <label>
              Password
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                required
                value={cred.password}
                onChange={e => setCred({ ...cred, password: e.target.value })}
              />
            </label>
            <Button className="btn primary block" type="submit">
              Sign in
            </Button>
            <button type="button" className="link" onClick={() => show(true)}>
              First time here, or forgot your password?
            </button>
          </form>
        )}
        {role && forgot && !sentTo && (
          <form className="form" onSubmit={askLink}>
            <p className="muted">
              {social
                ? 'Enter the email address your letting agent has for you.'
                : 'Enter the username or email you sign in with.'}{' '}
              We'll email you a link to choose a password.
            </p>
            <label>
              {social ? 'Email' : 'Email or username'}
              <input
                className="input"
                type={social ? 'email' : 'text'}
                autoComplete="username"
                autoCapitalize="none"
                required
                autoFocus
                value={cred.username}
                onChange={e => setCred({ ...cred, username: e.target.value })}
              />
            </label>
            <Button className="btn primary block" type="submit">
              Email me a link
            </Button>
            <button type="button" className="link" onClick={() => show(false)}>
              Back to sign in
            </button>
          </form>
        )}
        {role && sentTo && (
          <>
            <div className="auth-notice" role="status">
              <b>Check your inbox</b>
              <br />
              {social
                ? `If your letting agent has ${sentTo} on file, a link is on its way. It works for an hour. If nothing arrives, look in your spam folder, or ask your agent which email address they have for you.`
                : `If ${sentTo} can sign in here, a link is on its way to the email address of that account. It works for an hour. If nothing arrives, look in your spam folder, or ask an admin of your agency for a new password.`}
            </div>
            <button type="button" className="link" onClick={() => show(false)}>
              Back to sign in
            </button>
          </>
        )}
        {social && providers?.length > 0 && <div className="auth-or">or</div>}
        {social &&
          providers?.map(p => {
            const Icon = ICONS[p.id];
            return (
              <a
                key={p.id}
                className="btn outline block social-btn"
                href={`/api/auth/oauth/${p.id}/start?${new URLSearchParams({ role, next })}`}
              >
                {Icon && <Icon color={p.id === 'facebook' ? '#1877f2' : undefined} />} Continue with {p.name}
              </a>
            );
          })}
        {social && providers?.length > 0 && (
          <p className="social-note muted">
            Whichever way you sign in, use the email address your letting agent has for you.
          </p>
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
