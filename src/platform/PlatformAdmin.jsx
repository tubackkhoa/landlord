// smartprop.ai/admin: the list of agencies, each with its own subdomain and data.
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Agencies } from './Agencies';
import { Login } from './Login';
import '../styles/crud.css';
import './platform.css';

export default function PlatformAdmin() {
  const [signedIn, setSignedIn] = useState(null);
  useEffect(() => {
    api('/platform/me').then(
      m => setSignedIn(m.signedIn),
      () => setSignedIn(false),
    );
  }, []);
  if (signedIn == null) return null;
  return signedIn ? (
    <Agencies
      onSignOut={async () => {
        await api('/platform/logout', { method: 'POST' }).catch(() => {});
        setSignedIn(false);
      }}
      onExpired={() => setSignedIn(false)}
    />
  ) : (
    <Login onDone={() => setSignedIn(true)} />
  );
}
