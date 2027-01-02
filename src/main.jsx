// One build serves every site: the address decides which app opens.
//   smartprop.ai/admin -> PlatformAdmin   <agency>.smartprop.ai/admin -> AgencyAdmin   <agency>.smartprop.ai -> Portal
import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { PLATFORM_NAME } from '../shared/platform';
import { loadSite, site } from './lib/api';
import { applyBranding } from './lib/theme';
import './styles/index.css';

const apps = {
  portal: lazy(() => import('./Portal')),
  agencyAdmin: lazy(() => import('./admin/AgencyAdmin')),
  platformAdmin: lazy(() => import('./platform/PlatformAdmin')),
};

const root = createRoot(document.getElementById('root'));
loadSite().then(
  () => {
    applyBranding();
    const admin = /^\/admin\/?$/.test(location.pathname);
    const App = site.kind === 'platform' ? apps.platformAdmin : admin ? apps.agencyAdmin : apps.portal;
    document.title =
      site.kind === 'platform' ? `${PLATFORM_NAME} admin` : `${site.agency.name}${admin ? ' admin' : ''}`;
    root.render(
      <Suspense>
        <App />
      </Suspense>,
    );
  },
  () => root.render(<p style={{ padding: 40, textAlign: 'center' }}>We couldn't load this page. Please try again.</p>),
);
