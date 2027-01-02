import { Link } from 'react-router-dom';
import { base } from '../../lib/api';

export const crumb = label => (
  <>
    <Link to={`${base}/rent-protection`}>Rent protection</Link>
    {label && ' / ' + label}
  </>
);
