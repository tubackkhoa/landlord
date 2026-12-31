// The portal of one agency: agents, tenants and landlords.
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { SessionProvider, useSession, ROLE_HOME } from './auth/session';
import { RoleRoutes, ByRole, CatchAll, registerLayout } from './auth/guards';
import SignIn from './auth/SignIn';
import SetPassword from './auth/SetPassword';
// agent
import AgentLayout from './components/Layout';
import { base } from './lib/api';
import Home from './pages/Home';
import { Landlords, LandlordDetail } from './pages/Landlords';
import { Properties, PropertyDetail, Certificates } from './pages/Properties';
import { RentProtectionDashboard, Policies, LandlordRequests, Claims, AddRentProtection } from './pages/RentProtection';
import LandlordAdd from './pages/LandlordAdd';
import { Tenancies, TenancyDetail } from './pages/Tenancies';
import { Applications, Utilities, Referencing } from './pages/Services';
import Terms from './pages/Terms';
import Rent from './pages/Rent';
import Apply from './pages/Apply';
import RefereeForm from './pages/RefereeForm';
import { TenantPage } from './pages/TenantPage';
import ReferencePage from './pages/ReferencePage';
import { MySettings, ManageBranch, Search } from './pages/Misc';
// tenant
import TenantLayout from './tenant/TenantLayout';
import * as T from './tenant/pages';
import { References } from './tenant/References';
// landlord
import LandlordLayout from './landlord/LandlordLayout';
import * as LL from './landlord/pages';

registerLayout('agent', AgentLayout);
registerLayout('tenant', TenantLayout);
registerLayout('landlord', LandlordLayout);

function Root() {
  const { session } = useSession();
  if (session === undefined) return null;
  return <Navigate to={session.role ? ROLE_HOME[session.role] : '/sign-in'} replace />;
}

export default function Portal() { return (
  <SessionProvider>
    <HashRouter>
      <Routes>
        <Route path="/" element={<Root />} />
        <Route path="/sign-in" element={<SignIn />} />
        <Route path="/set-password" element={<SetPassword />} />
        <Route path="/apply/:token" element={<Apply />} />
        <Route path="/referee/:token" element={<RefereeForm />} />
        <Route path="/login" element={<Navigate to="/sign-in" replace />} />
        <Route path="/settings" element={<ByRole map={{ agent: MySettings, tenant: T.TenantSettings, landlord: LL.LandlordSettings }} />} />

        {/* ---------- agent (company) account ---------- */}
        <Route element={<RoleRoutes role="agent" layout={AgentLayout} />}>
          <Route path={`${base}/agent_home`} element={<Home />} />
          <Route path={`${base}/landlords`} element={<Landlords />} />
          <Route path={`${base}/landlords/:id`} element={<LandlordDetail />} />
          <Route path={`${base}/landlord/add`} element={<LandlordAdd />} />
          <Route path={`${base}/properties`} element={<Properties />} />
          <Route path={`${base}/property-certificates`} element={<Certificates />} />
          <Route path={`${base}/agent_manage_property/:id/:tab?`} element={<PropertyDetail />} />
          <Route path={`${base}/tenancies/:tab`} element={<Tenancies />} />
          <Route path={`${base}/tenancy/:id/:tab?`} element={<TenancyDetail />} />
          <Route path={`${base}/tenancy/:id/tenant/:tid/:tab?`} element={<TenantPage />} />
          <Route path={`${base}/prequal-applications`} element={<Applications />} />
          <Route path={`${base}/utility-management`} element={<Utilities />} />
          <Route path={`${base}/standalone-referencing/applications/:tab`} element={<Referencing />} />
          <Route path={`${base}/standalone-referencing/application/:id`} element={<ReferencePage />} />
          <Route path={`${base}/rent-protection`} element={<RentProtectionDashboard />} />
          <Route path={`${base}/rent-protection/policies`} element={<Policies />} />
          <Route path={`${base}/rent-protection/landlord-requests`} element={<LandlordRequests />} />
          <Route path={`${base}/rent-protection/claims`} element={<Claims />} />
          <Route path={`${base}/transfer-rpi`} element={<AddRentProtection />} />
          <Route path={`${base}/terms-of-business`} element={<Terms />} />
          <Route path={`${base}/rent-ad`} element={<Rent />} />
          <Route path={`${base}/agent-manage-company/:tab`} element={<ManageBranch />} />
          <Route path={`${base}/search`} element={<Search />} />
        </Route>

        {/* ---------- landlord account (landlord hub) ---------- */}
        <Route element={<RoleRoutes role="landlord" layout={LandlordLayout} />}>
          <Route path="/landlord-hub/home" element={<LL.LandlordHubHome />} />
          <Route path="/landlord-hub/landlord/:lid/property/:pid/:tab?" element={<LL.LandlordProperty />} />
          <Route path="/landlord-hub/landlord/:lid/property/:pid/tenancy/:id" element={<LL.LandlordTenancy />} />
          <Route path="/landlord-hub/sign/:id" element={<LL.SignContract />} />
          <Route path="/landlord-hub/offer/:id" element={<LL.OfferNotice />} />
          <Route path="/landlord-hub/report/:id" element={<LL.ReferenceReport />} />
          <Route path="/landlord-hub/terms/:id" element={<LL.SignTerms />} />
          <Route path="/landlord/home" element={<LL.LandlordRedirect />} />
        </Route>
        {/* ---------- tenant account ---------- */}
        <Route element={<RoleRoutes role="tenant" layout={TenantLayout} />}>
          <Route path="/tenant_home" element={<T.TenantHome />} />
          <Route path="/tenant/:t/tenancy-home/:tab?" element={<T.TenancyHome />} />
          <Route path="/tenant/:t/action-centre" element={<T.ActionCentre />} />
          <Route path="/tenant/:t/guide" element={<T.SignGuide />} />
          <Route path="/tenant/:t/sign" element={<T.SignAgreement />} />
          <Route path="/tenant-application-preview/:t" element={<T.ApplicationPreview />} />
          <Route path="/tenant-application/:t" element={<T.Application />} />
          <Route path="/tenant-application-completed/:t" element={<T.ApplicationCompleted />} />
          <Route path="/tenant-references/:t" element={<References />} />
          <Route path="/tenant_contract_signed/:t" element={<T.ContractSigned />} />
          <Route path="/broadband/:t" element={<T.Broadband />} />
          <Route path="/provide-guarantor/:t" element={<T.ProvideGuarantor />} />
        </Route>

        <Route path="*" element={<CatchAll />} />
      </Routes>
    </HashRouter>
  </SessionProvider>
); }
