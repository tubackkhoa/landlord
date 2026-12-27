import { NavLink, Outlet } from 'react-router-dom';
import { FaHome, FaCog } from 'react-icons/fa';
import { AgencyLogo, useDrawer, MenuButton, NavBackdrop } from '../components/ui';
import { ContactLinks, SiteFooter } from '../components/SiteInfo';

export default function LandlordLayout({ children }) {
  const drawer = useDrawer();
  return (
    <div className={drawer.shell}>
      <NavBackdrop drawer={drawer} />
      <aside className="sidebar" style={{ display: 'flex', flexDirection: 'column' }}>
        <nav style={{ marginTop: 0 }}>
          <NavLink to="/landlord-hub/home" className={() => 'nav-item' + (location.hash.includes('/landlord-hub') ? ' active' : '')}><FaHome /> Home</NavLink>
          <NavLink to="/settings" className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}><FaCog /> Settings</NavLink>
        </nav>
        <nav style={{ marginTop: 'auto' }}>
          <ContactLinks />
        </nav>
      </aside>
      <div className="main" style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
        <header className="topbar" style={{ justifyContent: 'flex-end' }}><MenuButton drawer={drawer} /><AgencyLogo /></header>
        <main style={{ flex: 1 }}>{children ?? <Outlet />}</main>
        <SiteFooter />
      </div>
    </div>
  );
}
