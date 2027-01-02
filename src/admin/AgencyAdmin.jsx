// <agency>.smartprop.ai/admin: agency admins manage who can sign in as an agent.
import { useState } from 'react';
import { SessionProvider, useSession } from '../auth/session';
import { AgencyLogo, AuthTop, Button, Form } from '../components/ui';
import { site } from '../lib/api';
import { f, People } from './People';
import '../styles/crud.css';
import './admin.css';

export default function AgencyAdmin() {
  return (
    <SessionProvider>
      <Gate />
    </SessionProvider>
  );
}

function Gate() {
  const { session, login, logout } = useSession(),
    [, redraw] = useState(0); // the header shows the logo
  if (session === undefined) return null;
  if (session.role === 'agent' && session.user.isAdmin)
    return (
      <Shell name={session.user.name} logout={logout}>
        <People onLook={() => redraw(n => n + 1)} />
      </Shell>
    );
  return (
    <div className="auth-page">
      <AuthTop />
      <div className="card auth-card admin-signin">
        <h1 className="auth-title">{site.agency.name} admin</h1>
        {session.role ? (
          <>
            <p>
              You're signed in as {session.user.name}, who isn't an admin of this agency. Ask an agency admin for
              access, or sign in with another account.
            </p>
            <div className="admin-actions">
              <a className="btn primary" href="/">
                Go to the portal
              </a>
              <Button variant="outline" onClick={logout}>
                Sign out
              </Button>
            </div>
          </>
        ) : (
          <Form
            submitLabel="Sign in"
            fields={[
              f('username', 'Email or username', 'text', { required: true }),
              f('password', 'Password', 'password', { required: true }),
            ]}
            onSubmit={v => login('agent', v)}
          />
        )}
        {!session.role && (
          <p style={{ margin: '14px 0 0', fontSize: 16 }}>
            <a href="/#/sign-in?role=agent">Forgot your password? Ask for a link on the sign-in page</a>
          </p>
        )}
      </div>
    </div>
  );
}

const Shell = ({ name, logout, children }) => (
  <div className="admin-shell">
    <header className="topbar">
      <AgencyLogo />
      <b>{site.agency.name} admin</b>
      <span className="admin-top">
        <span className="muted">{name}</span>
        <a className="btn outline sm" href="/">
          Portal
        </a>
        <Button variant="ghost sm" onClick={logout}>
          Sign out
        </Button>
      </span>
    </header>
    <main>{children}</main>
  </div>
);
