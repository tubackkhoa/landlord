// Shared by the pages of the landlord hub
import { FaFire, FaLeaf, FaLightbulb } from 'react-icons/fa';

export const line = a => [a.line1, a.line2].filter(Boolean).join(', ');
export const MGMT = {
  fullyManaged: 'Fully managed',
  managedAndRentCollection: 'Fully managed',
  letOnly: 'Let only',
  rentCollection: 'Rent collection',
};
export const TTYPE = { ast: 'AST', assured: 'Assured Tenancy' };
export const TSTATUS = {
  past: ['Completed', 'grey'],
  current: ['Active tenancy', 'green'],
  upcoming: ['Upcoming', 'blue'],
  openApplication: ['Open application', 'blue'],
};
export const DOCS = { epc: ['EPC', FaLeaf], gasSafety: ['Gas safety', FaFire], eicr: ['EICR', FaLightbulb] };
export const LinkButton = props => <button type="button" className="btn ghost sm" {...props} />;
