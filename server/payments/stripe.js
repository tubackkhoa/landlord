// The few calls to Stripe that this app needs. The person pays on Stripe's own page, so card details never come here.
const API = process.env.STRIPE_API || 'https://api.stripe.com'; // the tests use a pretend one
const VERSION = '2024-06-20';

// { a: { b: 1 }, c: [{ d: 2 }] } -> a[b]=1&c[0][d]=2
const flat = (o, prefix = '') =>
  Object.entries(o).flatMap(([k, v]) => {
    const name = prefix ? `${prefix}[${k}]` : k;
    return v == null ? [] : typeof v === 'object' ? flat(v, name) : [[name, String(v)]];
  });

async function call(key, method, path, params) {
  let r, out;
  try {
    r = await fetch(API + path, {
      method,
      signal: AbortSignal.timeout(15000),
      headers: {
        authorization: `Bearer ${key}`,
        'stripe-version': VERSION,
        ...(params && { 'content-type': 'application/x-www-form-urlencoded' }),
      },
      ...(params && { body: new URLSearchParams(flat(params)).toString() }),
    });
    out = await r.json();
  } catch {
    throw Object.assign(new Error('Could not reach Stripe. Please try again.'), { status: 502 });
  }
  if (r.ok) return out;
  console.error(
    'Stripe:',
    method,
    path.split('/').slice(0, 5).join('/'),
    r.status,
    out.error?.type,
    out.error?.code || '',
  );
  throw Object.assign(
    new Error(
      r.status === 401
        ? 'Stripe does not accept this key'
        : r.status === 403
          ? 'This key is not allowed to do that. Use a key that may read and write Checkout Sessions'
          : 'Stripe refused this. Check your Stripe account',
    ),
    { status: 502 },
  );
}

export const checkKey = key => call(key, 'GET', '/v1/checkout/sessions?limit=1');

export const createCheckout = (key, params) => call(key, 'POST', '/v1/checkout/sessions', params);

export const getCheckout = (key, id) => call(key, 'GET', `/v1/checkout/sessions/${encodeURIComponent(id)}`);

export const expireCheckout = (key, id) => call(key, 'POST', `/v1/checkout/sessions/${encodeURIComponent(id)}/expire`);
