import { createHmac, timingSafeEqual } from 'node:crypto';
import { get, run } from './db.js';
import { PLANS, planFromPrice } from './plans.js';

const KEY = process.env.STRIPE_SECRET_KEY;
const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET;
const API = process.env.STRIPE_API_BASE || 'https://api.stripe.com';

export const stripeReady = !!KEY;
export const paymentMode = !KEY ? 'off' : /^(sk|rk)_live_/.test(KEY) ? 'live' : 'test';
/** Without a Stripe key, local development gets a simulated checkout. Never in production. */
export const demoBilling = !KEY && process.env.NODE_ENV !== 'production';

function form(params, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const name = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, name, out); else out.append(name, String(v));
  }
  return out;
}

async function stripe(method, path, params) {
  const res = await fetch(`${API}/v1/${path}`, {
    method,
    headers: { authorization: `Bearer ${KEY}`, 'stripe-version': '2024-06-20', 'content-type': 'application/x-www-form-urlencoded' },
    body: params && form(params),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json();
  if (!res.ok) {
    console.error('stripe error', res.status, path, data.error?.type, data.error?.message);
    const message = data.error?.type === 'card_error' ? data.error.message : 'The payment provider returned an error. Please try again.';
    throw Object.assign(new Error(message), { status: 502 });
  }
  return data;
}

const LIVE = ['active', 'trialing', 'past_due'];

/** Copies a subscription's current state from Stripe onto its organisation. */
async function syncSubscription(id) {
  const sub = await stripe('GET', `subscriptions/${encodeURIComponent(id)}`);
  const org = get('SELECT * FROM orgs WHERE id = ?', sub.metadata?.org_id || '')
    || get('SELECT * FROM orgs WHERE stripe_subscription_id = ?', sub.id);
  if (!org) return;
  // A late event about an old subscription must not switch off the current one.
  if (org.stripe_subscription_id && org.stripe_subscription_id !== sub.id && !LIVE.includes(sub.status)) return;
  if (sub.status === 'incomplete' || sub.status === 'incomplete_expired') return;
  const item = sub.items.data[0];
  const interval = item.price.recurring.interval;
  const plan = planFromPrice(item.price.unit_amount, interval) || sub.metadata?.plan;
  const periodEnd = sub.current_period_end ?? item.current_period_end;
  run(
    `UPDATE orgs SET plan = ?, status = ?, billing_interval = ?, period_end = ?, cancel_at_period_end = ?,
      stripe_customer_id = ?, stripe_subscription_id = ? WHERE id = ?`,
    plan, sub.status, interval, periodEnd ? periodEnd * 1000 : null, sub.cancel_at_period_end ? 1 : 0,
    typeof sub.customer === 'string' ? sub.customer : sub.customer.id, sub.id, org.id,
  );
}

/** Starts checkout, or changes the plan if there is already a live subscription. */
export async function checkout({ org, email, plan, interval, appUrl }) {
  const p = PLANS[plan];
  if (demoBilling) return { url: `/checkout-test?plan=${plan}&interval=${interval}` };
  if (!stripeReady) throw Object.assign(new Error('Payments are not set up on this server yet.'), { status: 503 });
  const price = { currency: 'usd', unit_amount: p[interval], recurring: { interval } };

  if (org.stripe_subscription_id && LIVE.includes(org.status)) {
    const sub = await stripe('GET', `subscriptions/${org.stripe_subscription_id}`);
    const item = sub.items.data[0];
    const product = typeof item.price.product === 'string' ? item.price.product : item.price.product.id;
    await stripe('POST', `subscriptions/${sub.id}`, {
      items: { 0: { id: item.id, price_data: { ...price, product } } },
      metadata: { org_id: org.id, plan },
      cancel_at_period_end: false,
      proration_behavior: 'always_invoice',
      payment_behavior: 'error_if_incomplete', // no upgrade unless the charge succeeds
    });
    await syncSubscription(sub.id);
    return { url: '/app/billing?changed=1' };
  }

  const session = await stripe('POST', 'checkout/sessions', {
    mode: 'subscription',
    client_reference_id: org.id,
    customer: org.stripe_customer_id,
    customer_email: org.stripe_customer_id ? undefined : email,
    allow_promotion_codes: true,
    line_items: { 0: { quantity: 1, price_data: { ...price, product_data: { name: `Blotward ${p.name}` } } } },
    subscription_data: { metadata: { org_id: org.id, plan } },
    success_url: `${appUrl}/app/billing?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl}/pricing`,
  });
  return { url: session.url };
}

/** On return from Checkout, so access is instant even if the webhook is slow. */
export async function syncCheckout(org, sessionId) {
  if (!stripeReady || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return;
  const session = await stripe('GET', `checkout/sessions/${sessionId}`);
  if (session.client_reference_id === org.id && session.subscription) await syncSubscription(session.subscription);
}

export async function portal(org, appUrl) {
  if (!stripeReady || !org.stripe_customer_id) throw Object.assign(new Error('There is no paid subscription to manage yet.'), { status: 400 });
  return { url: (await stripe('POST', 'billing_portal/sessions', { customer: org.stripe_customer_id, return_url: `${appUrl}/app/billing` })).url };
}

export function activateDemo(orgId, plan, interval) {
  const days = interval === 'year' ? 365 : 30;
  run('UPDATE orgs SET plan = ?, status = ?, billing_interval = ?, period_end = ? WHERE id = ?',
    plan, 'active', interval, Date.now() + days * 86_400_000, orgId);
}

export function validSignature(raw, header, now = Date.now()) {
  if (!WEBHOOK_SECRET) return false;
  const parts = (header || '').split(',').map((p) => p.split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  if (!t || !(Math.abs(now / 1000 - Number(t)) < 300)) return false;
  const expected = Buffer.from(createHmac('sha256', WEBHOOK_SECRET).update(`${t}.`).update(raw).digest('hex'));
  return parts.some(([k, v]) => {
    const got = Buffer.from(v || '');
    return k === 'v1' && got.length === expected.length && timingSafeEqual(got, expected);
  });
}

/** Always re-reads the subscription from Stripe, so duplicate or out-of-order events are harmless. */
export async function handleWebhook(event) {
  const o = event.data.object;
  if (event.type === 'checkout.session.completed' && o.subscription) await syncSubscription(o.subscription);
  else if (event.type.startsWith('customer.subscription.')) await syncSubscription(o.id);
}
