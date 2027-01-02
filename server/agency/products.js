// Rent protection products an agency offers: what the provider charges, and the price for the landlord (kv landlord_products).
import { repo } from '../core/db.js';
import { gbp } from '../core/format.js';
import { fail, tx } from '../core/http.js';

const products = () => (repo.kvGet('landlord_products') || []).map((p, i) => ({ ...p, id: p.id ?? i + 1 }));
const saveAll = list => repo.kvSet('landlord_products', list);
const pounds = (v, label) => (v !== '' && v != null && +v >= 0 ? gbp(+v) : fail(400, `${label} must be a number`));
const text = (v, label) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) fail(400, `${label} is required`);
  return s.slice(0, 100);
};

function build(b, prev) {
  // money in pounds
  const n = { ...prev };
  if (!b || typeof b !== 'object') fail(400, 'Send a product');
  if (!prev || 'productCode' in b) n.productCode = text(b.productCode, 'Product');
  if (!prev || 'provider' in b) n.provider = text(b.provider, 'Provider');
  if (!prev || 'months' in b)
    n.months =
      Number.isInteger(+b.months) && +b.months > 0 && +b.months <= 60
        ? +b.months
        : fail(400, 'Term must be a number of months');
  if (!prev || 'fee' in b) n.goodlordFee = pounds(b.fee, 'Fee'); // named by the original data
  if (!prev || 'rentFrom' in b || 'rentTo' in b)
    n.rentRange = { from: pounds(b.rentFrom || 0, 'Lowest rent'), to: pounds(b.rentTo, 'Highest rent') };
  if (n.rentRange.to.amount < n.rentRange.from.amount) fail(400, 'The highest rent must be more than the lowest');
  if (!prev || 'paymentPlan' in b)
    n.paymentPlan = ['One-off', 'Monthly'].includes(b.paymentPlan)
      ? b.paymentPlan
      : prev && b.paymentPlan === prev.paymentPlan
        ? b.paymentPlan
        : fail(400, 'Payment must be One-off or Monthly');
  if ('price' in b) n.price = b.price === '' || b.price == null ? null : pounds(b.price, 'Price');
  return n;
}
const find = (list, id) => list.find(p => String(p.id) === id) || fail(404, 'not found');

export function productRoutes(app) {
  app.get('/api/rent-protection/products', (req, res) => res.json(products()));
  app.post(
    '/api/rent-protection/products',
    tx(req => {
      const list = products(),
        p = { price: null, ...build(req.body), id: Math.max(0, ...list.map(x => x.id)) + 1 };
      saveAll([...list, p]);
      return p;
    }),
  );
  app.put(
    '/api/rent-protection/products/:id',
    tx(req => {
      const list = products(),
        old = find(list, req.params.id),
        p = build(req.body, old);
      saveAll(list.map(x => (x === old ? p : x)));
      return p;
    }),
  );
  app.delete(
    '/api/rent-protection/products/:id',
    tx(req => {
      const list = products(),
        p = find(list, req.params.id);
      saveAll(list.filter(x => x !== p));
      return { ok: true };
    }),
  );
}
