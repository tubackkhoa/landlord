import { NavLink, Outlet } from 'react-router-dom';
import { FaHome, FaCog, FaCommentAlt, FaEnvelope, FaQuestionCircle } from 'react-icons/fa';
import { useDrawer, MenuButton, NavBackdrop } from '../components/ui';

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
          <a className="nav-item" href="https://goodlord.wufoo.com/forms/landlord-feedback/" target="_blank" rel="noreferrer"><FaCommentAlt /> Feedback</a>
          <a className="nav-item" href="https://contact.goodlord.co/" target="_blank" rel="noreferrer"><FaEnvelope /> Contact us</a>
          <a className="nav-item" href="https://landlordhelp.goodlord.co/s/" target="_blank" rel="noreferrer"><FaQuestionCircle /> Help centre</a>
        </nav>
      </aside>
      <div className="main" style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
        <header className="topbar" style={{ justifyContent: 'flex-end' }}><MenuButton drawer={drawer} /><span className="gl-brand">goodlord</span></header>
        <main style={{ flex: 1 }}>{children ?? <Outlet />}</main>
        <footer className="ll-footer">
          <a href="https://www.goodlord.co/privacy-policy" target="_blank" rel="noreferrer">Privacy Policy</a>
          <p>Company Number: 8933499 VAT: 274970368</p>
          <p>Oh Goodlord Limited is an Appointed Representative of Goodlord Protect Limited for general insurance products and credit broking. Goodlord Protect Limited is directly authorised by the Financial Conduct Authority, registration number 836727. You can check this information on the Financial Services Register by visiting http://www.fca.org.uk/register or by telephoning 0800 111 6768 (Freephone) or 0300 500 8082 from the UK. The FCA is the independent watchdog that regulates financial services</p>
        </footer>
      </div>
    </div>
  );
}
