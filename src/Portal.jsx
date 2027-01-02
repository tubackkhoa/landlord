// The portal of one agency: agents, tenants and landlords.
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import AgentLayout from './agent/AgentLayout';
import Home from './agent/Home';
import LandlordAdd from './agent/landlords/LandlordAdd';
import { LandlordDetail, Landlords } from './agent/landlords/Landlords';
import { Certificates } from './agent/properties/Certificates';
import { Properties } from './agent/properties/Properties';
import { PropertyDetail } from './agent/properties/PropertyDetail';
import Rent from './agent/Rent';
import { AddRentProtection } from './agent/rent-protection/AddRentProtection';
import { Claims } from './agent/rent-protection/Claims';
import { RentProtectionDashboard } from './agent/rent-protection/Dashboard';
import { LandlordRequests } from './agent/rent-protection/LandlordRequests';
import { Policies } from './agent/rent-protection/Policies';
import { Search } from './agent/Search';
import { Applications } from './agent/services/Applications';
import ReferencePage from './agent/services/ReferencePage';
import { Referencing } from './agent/services/Referencing';
import { Utilities } from './agent/services/Utilities';
import { ManageBranch } from './agent/settings/ManageBranch';
import { MySettings } from './agent/settings/MySettings';
import { Tenancies } from './agent/tenancies/Tenancies';
import { TenancyDetail } from './agent/tenancies/TenancyDetail';
import { TenantPage } from './agent/tenant/TenantPage';
import Terms from './agent/Terms';
import { ByRole, CatchAll, registerLayout, RoleRoutes } from './auth/guards';
import { ROLE_HOME, SessionProvider, useSession } from './auth/session';
import SetPassword from './auth/SetPassword';
import SignIn from './auth/SignIn';
import { LandlordHubHome, LandlordRedirect } from './landlord/Home';
import LandlordLayout from './landlord/LandlordLayout';
import { LandlordProperty } from './landlord/Property';
import { LandlordSettings } from './landlord/Settings';
import { OfferNotice, ReferenceReport, SignContract, SignTerms } from './landlord/Signing';
import { LandlordTenancy } from './landlord/Tenancy';
import { base } from './lib/api';
import Apply from './public/Apply';
import RefereeForm from './public/RefereeForm';
import { ActionCentre } from './tenant/ActionCentre';
import { Application, ApplicationCompleted, ApplicationPreview } from './tenant/Application';
import { Broadband } from './tenant/Broadband';
import { ContractSigned } from './tenant/ContractSigned';
import { ProvideGuarantor } from './tenant/Guarantor';
import { TenantHome } from './tenant/Home';
import { References } from './tenant/References';
import { TenantSettings } from './tenant/Settings';
import { SignAgreement, SignGuide } from './tenant/Signing';
import { TenancyHome } from './tenant/TenancyHome';
import TenantLayout from './tenant/TenantLayout';

registerLayout('agent', AgentLayout);
registerLayout('tenant', TenantLayout);
registerLayout('landlord', LandlordLayout);

function Root() {
  const { session } = useSession();
  if (session === undefined) return null;
  return <Navigate to={session.role ? ROLE_HOME[session.role] : '/sign-in'} replace />;
}

export default function Portal() {
  return (
    <SessionProvider>
      <HashRouter>
        <Routes>
          <Route path="/" element={<Root />} />
          <Route path="/sign-in" element={<SignIn />} />
          <Route path="/set-password" element={<SetPassword />} />
          <Route path="/apply/:token" element={<Apply />} />
          <Route path="/referee/:token" element={<RefereeForm />} />
          <Route path="/login" element={<Navigate to="/sign-in" replace />} />
          <Route
            path="/settings"
            element={<ByRole map={{ agent: MySettings, tenant: TenantSettings, landlord: LandlordSettings }} />}
          />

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
            <Route path="/landlord-hub/home" element={<LandlordHubHome />} />
            <Route path="/landlord-hub/landlord/:lid/property/:pid/:tab?" element={<LandlordProperty />} />
            <Route path="/landlord-hub/landlord/:lid/property/:pid/tenancy/:id" element={<LandlordTenancy />} />
            <Route path="/landlord-hub/sign/:id" element={<SignContract />} />
            <Route path="/landlord-hub/offer/:id" element={<OfferNotice />} />
            <Route path="/landlord-hub/report/:id" element={<ReferenceReport />} />
            <Route path="/landlord-hub/terms/:id" element={<SignTerms />} />
            <Route path="/landlord/home" element={<LandlordRedirect />} />
          </Route>
          {/* ---------- tenant account ---------- */}
          <Route element={<RoleRoutes role="tenant" layout={TenantLayout} />}>
            <Route path="/tenant_home" element={<TenantHome />} />
            <Route path="/tenant/:t/tenancy-home/:tab?" element={<TenancyHome />} />
            <Route path="/tenant/:t/action-centre" element={<ActionCentre />} />
            <Route path="/tenant/:t/guide" element={<SignGuide />} />
            <Route path="/tenant/:t/sign" element={<SignAgreement />} />
            <Route path="/tenant-application-preview/:t" element={<ApplicationPreview />} />
            <Route path="/tenant-application/:t" element={<Application />} />
            <Route path="/tenant-application-completed/:t" element={<ApplicationCompleted />} />
            <Route path="/tenant-references/:t" element={<References />} />
            <Route path="/tenant_contract_signed/:t" element={<ContractSigned />} />
            <Route path="/broadband/:t" element={<Broadband />} />
            <Route path="/provide-guarantor/:t" element={<ProvideGuarantor />} />
          </Route>

          <Route path="*" element={<CatchAll />} />
        </Routes>
      </HashRouter>
    </SessionProvider>
  );
}
