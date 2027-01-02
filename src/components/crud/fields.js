// Building blocks for the forms in specs/ : f(name, label, type, extra) makes one field

export const today = () => new Date().toISOString().slice(0, 10);
export const day = v => (v || '').slice(0, 10);
export const opts = o => Object.entries(o);
export const f = (name, label, type, extra) => ({ name, label, type, ...extra });
export const req = { required: true };
export const STAGE_OPTIONS = [
  [1, 'Draft'],
  [2, 'Sign up'],
  [3, 'Referencing'],
  [5, 'Final signing'],
  [7, 'Final signing: all signed'],
  [6, 'Complete'],
];
export const PROPERTY = f('propertyId', 'Property', 'select', { ...req, from: 'properties' });

export const TENANCY_DOCS = [
  ['agreement', 'Tenancy agreement'],
  ['terms', 'Written statement of terms'],
  ['guide', 'Tenancy guide'],
  ['deposit', 'Deposit protection information'],
  ['other', 'Other document'],
];
export const FILE = f('file', 'File (PDF, image or Word, up to 10 MB)', 'file', {
  ...req,
  accept: '.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx',
});
export const without = (v, ...keys) => Object.fromEntries(Object.entries(v).filter(([k]) => !keys.includes(k)));

export const readFile = file =>
  new Promise((ok, no) => {
    if (file.size > 10e6) return no(new Error('Files can be up to 10 MB'));
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(new Error('Could not read the file'));
    r.readAsDataURL(file);
  });
