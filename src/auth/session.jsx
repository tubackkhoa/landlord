import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api } from '../lib/api';

const Ctx = createContext(null);
export const ROLE_HOME = { agent: '/company/glaBPYGy06/agent_home', tenant: '/tenant_home', landlord: '/landlord-hub/home' };

export function SessionProvider({ children }) {
  const [session, setSession] = useState(undefined); // undefined = loading
  const refresh = useCallback(() => api('/auth/me').then(setSession, () => setSession({ role: null })), []);
  useEffect(() => { refresh(); }, [refresh]);
  const login = async (role, credentials) => { const s = await api('/auth/login', { method: 'POST', body: { role, ...credentials } }); setSession(s); return s; };
  const logout = async () => { await api('/auth/logout', { method: 'POST' }); setSession({ role: null }); };
  return <Ctx.Provider value={{ session, login, logout, refresh }}>{children}</Ctx.Provider>;
}
export const useSession = () => useContext(Ctx);
