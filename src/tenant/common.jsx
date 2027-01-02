// Shared by the pages of the tenant portal
import { useParams } from 'react-router-dom';
import { NotFound } from '../components/ui';
import { api, useApi } from '../lib/api';

// :t in the URL picks one of the signed-in tenant's own tenancies; pages without :t use the newest one
export const useTenant = () => {
  const { t } = useParams();
  return useApi('/tenant/me', { t });
};
export const loading = error => (error ? <NotFound /> : null);
export const write = (path, t, method, body) => api(`/tenant/${path}?t=${t}`, { method, body });
export const gbp = n => '£' + (n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const STEPS = ['Application', 'Referencing', 'Sign', 'Pay', 'Complete'];

export const stepIndex = ({ tenancy, tenant: { stage, allSigned }, moveInMonies: m }) =>
  m?.shouldPay
    ? 3
    : tenancy.stage === 6
      ? 5
      : stage <= 2
        ? 0
        : ![5, 7].includes(tenancy.stage)
          ? 1
          : tenancy.stage === 5 || !allSigned
            ? 2
            : 4; // 6 = complete, 5/7 = final signing
