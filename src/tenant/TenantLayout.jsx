import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { FaCog, FaHome, FaIdCard, FaThList } from 'react-icons/fa';
import { useSession } from '../auth/session';
import { ContactLinks, SiteFooter } from '../components/SiteInfo';
import { AgencyLogo, MenuButton, NavBackdrop, useDrawer } from '../components/ui';

export default function TenantLayout({ children }) {
  const { session } = useSession();
  const { pathname } = useLocation();
  // keep the menu on the tenancy being viewed when the tenant has several
  const inUrl = +(pathname.match(/\/(\d+)(\/|$)/)?.[1] ?? 0);
  const t = session?.user?.tenantIds?.includes(inUrl) ? inUrl : session?.user?.id;
  const NAV = [
    [`/tenant/${t}/tenancy-home/overview`, 'Home', FaHome, '/tenancy-home'],
    ['/tenant_home', 'My tenancies', FaIdCard],
    [`/tenant/${t}/action-centre`, 'Action centre', FaThList],
    ['/settings', 'Settings', FaCog],
  ];
  const drawer = useDrawer();
  return (
    <div className={drawer.shell}>
      <NavBackdrop drawer={drawer} />
      <aside className="sidebar" style={{ display: 'flex', flexDirection: 'column' }}>
        <nav style={{ marginTop: 0 }}>
          {NAV.map(([to, label, Icon, match]) => (
            <NavLink
              key={label}
              to={to}
              className={({ isActive }) =>
                'nav-item' + (isActive || (match && pathname.includes(match)) ? ' active' : '')
              }
            >
              <Icon /> {label}
            </NavLink>
          ))}
        </nav>
        <nav style={{ marginTop: 'auto' }}>
          <ContactLinks />
        </nav>
      </aside>
      <div className="main" style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
        <header className="topbar" style={{ justifyContent: 'flex-end' }}>
          <MenuButton drawer={drawer} />
          <AgencyLogo />
        </header>
        <main style={{ flex: 1 }}>{children ?? <Outlet />}</main>
        <SiteFooter />
      </div>
    </div>
  );
}
