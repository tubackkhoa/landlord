import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { FaHome, FaIdCard, FaThList, FaCog, FaCommentAlt, FaEnvelope, FaQuestionCircle } from 'react-icons/fa';
import { useSession } from '../auth/session';
import { useDrawer, MenuButton, NavBackdrop } from '../components/ui';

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
            <NavLink key={label} to={to} className={({ isActive }) => 'nav-item' + (isActive || (match && pathname.includes(match)) ? ' active' : '')}><Icon /> {label}</NavLink>
          ))}
        </nav>
        <nav style={{ marginTop: 'auto' }}>
          <a className="nav-item" href="https://goodlord.wufoo.com/forms/z1ekdfgi1006937/" target="_blank" rel="noreferrer"><FaCommentAlt /> Feedback</a>
          <a className="nav-item" href="https://contact.goodlord.co/tag/s/" target="_blank" rel="noreferrer"><FaEnvelope /> Contact us</a>
          <a className="nav-item" href="https://tenanthelp.goodlord.co/" target="_blank" rel="noreferrer"><FaQuestionCircle /> Help centre</a>
        </nav>
      </aside>
      <div className="main" style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
        <header className="topbar" style={{ justifyContent: 'flex-end' }}><MenuButton drawer={drawer} /><img src="/logo.png" alt="" className="avatar" /></header>
        <main style={{ flex: 1 }}>{children ?? <Outlet />}</main>
        <footer className="tenant-footer">
          <div><small>powered by</small><div className="brand">goodlord</div></div>
          <div>Got a question? <a href="https://tenanthelp.goodlord.co/" target="_blank" rel="noreferrer">Find answers or contact us</a></div>
          <p>© 2026 Oh Goodlord Ltd is an appointed representative of Goodlord Protect Ltd, which is authorised and regulated by the Financial Conduct Authority (FRN 836727). Company number 8933499.</p>
        </footer>
      </div>
    </div>
  );
}
