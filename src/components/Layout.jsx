import { useState, useEffect } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { FaChevronDown, FaChevronUp } from 'react-icons/fa';
import { FaHome, FaUsers, FaKey, FaHouseUser, FaIdCard, FaFire, FaUserCheck, FaShieldAlt, FaFileSignature, FaPoundSign, FaUserCog, FaStore, FaAddressCard, FaQuestionCircle, FaSearch } from 'react-icons/fa';
import { base, useApi } from '../lib/api';
import { Modal, Form, useDrawer, MenuButton, NavBackdrop } from './ui';
import { api } from '../lib/api';

const NAV = [
  { to: `${base}/agent_home`, label: 'Home', icon: FaHome },
  { section: 'Manage' },
  { to: `${base}/landlords`, label: 'Landlords', icon: FaUsers },
  { label: 'Properties', icon: FaKey, match: ['properties', 'property-certificates', 'agent_manage_property'], children: [
    { to: `${base}/properties`, label: 'All properties' }, { to: `${base}/property-certificates`, label: 'Certificates' }] },
  { to: `${base}/tenancies/all`, label: 'Tenancies', icon: FaHouseUser, match: ['tenancies', '/tenancy/'] },
  { section: 'Services' },
  { to: `${base}/prequal-applications`, label: 'Applications', icon: FaIdCard },
  { to: `${base}/utility-management`, label: 'Utilities', icon: FaFire },
  { to: `${base}/standalone-referencing/applications/open`, label: 'Referencing', icon: FaUserCheck, match: ['standalone-referencing'] },
  { label: 'Rent protection', icon: FaShieldAlt, match: ['rent-protection', 'transfer-rpi'], children: [
    { to: `${base}/rent-protection`, label: 'Dashboard', badge: 'NEW' }, { group: 'Policies' },
    { to: `${base}/rent-protection/policies`, label: 'View policies' }, { to: `${base}/rent-protection/landlord-requests`, label: 'Landlord requests' },
    { to: `${base}/transfer-rpi`, label: 'Add rent protection' }, { group: 'Claims' }, { to: `${base}/rent-protection/claims`, label: 'View claims' }] },
  { to: `${base}/terms-of-business`, label: 'Terms of business', icon: FaFileSignature },
  { to: `${base}/rent-ad`, label: 'Rent', icon: FaPoundSign },
  { section: 'Settings' },
  { to: `/settings`, label: 'My settings', icon: FaUserCog },
  { to: `${base}/agent-manage-company/company-details`, label: 'Manage branch', icon: FaStore, match: ['agent-manage-company'] },
  { gap: true },
  { href: 'https://info.goodlord.co/hub', label: 'Agent hub', icon: FaAddressCard },
  { href: 'https://www.goodlord.co/help-support', label: 'Help and support', icon: FaQuestionCircle },
];

const isMatch = (n, path) => n.match?.some(m => path.includes(m));
function NavEntry({ n }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(isMatch(n, pathname));
  useEffect(() => { if (isMatch(n, pathname)) setOpen(true); }, [pathname]);
  if (n.section) return <div className="nav-section">{n.section}</div>;
  if (n.gap) return <div style={{ height: 16 }} />;
  if (n.href) return <a className="nav-item" href={n.href} target="_blank" rel="noreferrer"><n.icon /> {n.label}</a>;
  if (n.children) return (
    <>
      <button className={'nav-item' + (isMatch(n, pathname) ? ' active-parent' : '')} onClick={() => setOpen(!open)}>
        <n.icon /> {n.label} <span style={{ marginLeft: 'auto' }}>{open ? <FaChevronUp /> : <FaChevronDown />}</span>
      </button>
      {open && <div className="nav-children">{n.children.map((c, i) => c.group ? <div key={i} className="nav-group">{c.group}</div>
        : <NavLink key={i} end to={c.to} className={({ isActive }) => 'nav-item sub' + (isActive ? ' active' : '')}>{c.label}{c.badge && <span className="new-badge">{c.badge}</span>}</NavLink>)}</div>}
    </>
  );
  return <NavLink to={n.to} className={({ isActive }) => 'nav-item' + (isActive || isMatch(n, pathname) ? ' active' : '')}><n.icon /> {n.label}</NavLink>;
}

export default function Layout({ children }) {
  const [newLL, setNewLL] = useState(false);
  const [q, setQ] = useState('');
  const nav = useNavigate();
  const drawer = useDrawer();
  return (
    <div className={drawer.shell}>
      <NavBackdrop drawer={drawer} />
      <aside className="sidebar">
        <button className="btn primary block" onClick={() => nav(`${base}/landlord/add`)}>New landlord</button>
        <nav>{NAV.map((n, i) => <NavEntry key={i} n={n} />)}</nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <MenuButton drawer={drawer} />
          <FaSearch className="muted" />
          <input placeholder="search properties, landlords, tenants" value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && nav(`${base}/search?q=${encodeURIComponent(q)}`)} />
          <img src="/logo.png" alt="" className="avatar" />
        </header>
        <main>{children ?? <Outlet />}</main>
      </div>
      {newLL && (
        <Modal title="New landlord" onClose={() => setNewLL(false)}>
          <Form fields={[{ name: 'name', label: 'Full name', required: true }, { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone' }, { name: 'address1', label: 'Address line 1' }, { name: 'city', label: 'City' }, { name: 'postcode', label: 'Postcode' }]}
            submitLabel="Create landlord"
            onSubmit={async v => {
              const l = await api('/landlords', { method: 'POST', body: { name: v.name, email: v.email, phone: v.phone || '', companyId: 2653, address: { address1: v.address1, city: v.city, postcode: v.postcode }, aml: { amlCheck: null, supportsAml: true }, propertyIds: [] } });
              setNewLL(false); nav(`${base}/landlords/${l.id}`);
            }} />
        </Modal>
      )}
    </div>
  );
}
