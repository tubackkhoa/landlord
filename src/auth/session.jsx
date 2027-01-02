import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, base } from '../lib/api';
import { ChooseNewPassword } from './ChangePassword';

const Ctx = createContext(null);

export const ROLE_HOME = { agent: `${base}/agent_home`, tenant: '/tenant_home', landlord: '/landlord-hub/home' };

export function SessionProvider({ children }) {
  const [session, setSession] = useState(undefined); // undefined = loading
  const typed = useRef(null);
  const refresh = useCallback(() => api('/auth/me').then(setSession, () => setSession({ role: null })), []);
  useEffect(() => {
    refresh();
    window.addEventListener('signed-out', refresh);
    return () => window.removeEventListener('signed-out', refresh);
  }, [refresh]);
  const login = async (role, credentials) => {
    const s = await api('/auth/login', { method: 'POST', body: { role, ...credentials } });
    typed.current = credentials?.password;
    setSession(s);
    return s;
  };
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' });
    setSession({ role: null });
  };
  return (
    <Ctx.Provider value={{ session, login, logout, refresh }}>
      {session?.user?.mustChangePassword ? (
        <ChooseNewPassword typed={typed.current} onDone={refresh} onSignOut={logout} />
      ) : (
        children
      )}
    </Ctx.Provider>
  );
}

export const useSession = () => useContext(Ctx);
