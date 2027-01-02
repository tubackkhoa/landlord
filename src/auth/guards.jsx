import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { NotFound } from '../components/ui';
import { useSession } from './session';

// Routes of one account type. Not signed in -> sign-in; other account type -> "Page not found" (like the original).
export function RoleRoutes({ role, layout: Layout }) {
  const { session } = useSession();
  const loc = useLocation();
  if (session === undefined) return null;
  if (!session.role) return <Navigate to={`/sign-in?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (session.role !== role)
    return (
      <RoleLayoutFor role={session.role}>
        <NotFound />
      </RoleLayoutFor>
    );
  return (
    <Layout>
      <Outlet />
    </Layout>
  );
}

// Picks an element per role for URLs shared by several account types (e.g. /settings)
export function ByRole({ map }) {
  const { session } = useSession();
  if (session === undefined) return null;
  if (!session.role) return <Navigate to="/sign-in" replace />;
  const El = map[session.role];
  return <RoleLayoutFor role={session.role}>{El ? <El /> : <NotFound />}</RoleLayoutFor>;
}

const layouts = {};

export const registerLayout = (role, L) => {
  layouts[role] = L;
};

export function RoleLayoutFor({ role, children }) {
  const L = layouts[role];
  return L ? <L>{children}</L> : children;
}

export function CatchAll() {
  const { session } = useSession();
  if (session === undefined) return null;
  if (!session.role) return <Navigate to="/sign-in" replace />;
  return (
    <RoleLayoutFor role={session.role}>
      <NotFound />
    </RoleLayoutFor>
  );
}
