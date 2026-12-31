import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 3907;
const BASE = `http://localhost:${PORT}`;
const calls = [];
const mail = []; let mailDown = false;
let sub = null;
const stripe = createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  if (req.url === '/emails') {
    if (!mailDown) mail.push(JSON.parse(body));
    res.writeHead(mailDown ? 500 : 200); return res.end('{}');
  }
  const p = Object.fromEntries(new URLSearchParams(body));
  calls.push({ method: req.method, url: req.url, p });
  let out;
  if (req.url === '/v1/checkout/sessions') {
    sub = { id: 'sub_1', status: 'active', customer: 'cus_1', cancel_at_period_end: false, metadata: { org_id: p['subscription_data[metadata][org_id]'], plan: p['subscription_data[metadata][plan]'] },
      items: { data: [{ id: 'si_1', current_period_end: 2e9, price: { product: 'prod_1', unit_amount: +p['line_items[0][price_data][unit_amount]'], recurring: { interval: p['line_items[0][price_data][recurring][interval]'] } } }] } };
    out = { id: 'cs_test_1', url: 'https://checkout.stripe.test/1' };
  } else if (req.url === '/v1/checkout/sessions/cs_test_1') out = { client_reference_id: sub.metadata.org_id, subscription: 'sub_1' };
  else if (req.url === '/v1/subscriptions/sub_1') {
    if (req.method === 'POST') { sub.items.data[0].price.unit_amount = +p['items[0][price_data][unit_amount]']; sub.items.data[0].price.recurring.interval = p['items[0][price_data][recurring][interval]']; }
    out = sub;
  }
  res.writeHead(out ? 200 : 404, { 'content-type': 'application/json' }); res.end(JSON.stringify(out || { error: { message: 'no' } }));
});

let app; let db;
before(async () => {
  await new Promise((r) => stripe.listen(3908, r));
  Object.assign(process.env, { PORT, TRUST_PROXY: '1', APP_URL: BASE, DATABASE_PATH: ':memory:', STRIPE_SECRET_KEY: 'sk_x', STRIPE_WEBHOOK_SECRET: 'whsec_x', STRIPE_API_BASE: 'http://localhost:3908', EMAIL_API_KEY: 're_x', EMAIL_FROM: 'Blotward <hi@example.com>', EMAIL_API_BASE: 'http://localhost:3908' });
  ({ server: app } = await import('../server/index.js'));
  if (!app.listening) await new Promise((r) => app.once('listening', r));
  db = await import('../server/db.js');
});
after(() => { app.close(); app.closeAllConnections(); stripe.close(); stripe.closeAllConnections(); });

let ips = 0;
function client() {
  let cookie = '';
  const ip = `10.0.${++ips >> 8}.${ips & 255}`; // each client is its own visitor to the rate limiter
  return async (method, path, body, headers = {}) => {
    const res = await fetch(BASE + path, { method, headers: { origin: BASE, cookie, 'x-forwarded-for': ip, ...headers }, body: body && JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
}
/** Waits for the next email to this address whose subject matches. */
async function nextMail(to, subject, seen = 0) {
  const match = () => mail.filter((m) => m.to[0] === to && subject.test(m.subject));
  for (let i = 0; i < 100 && match().length <= seen; i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(match().length > seen, `no "${subject}" email to ${to}`);
  return match().at(-1);
}
const linkToken = (m) => /\/(?:reset|verify)#([\w-]+)/.exec(m.text)[1];
let n = 0;
async function org() {
  const c = client();
  const r = await c('POST', '/api/signup', { email: `u${++n}@example.com`, company: `Co ${n}`, password: 'long enough pw' });
  assert.equal(r.status, 200);
  const me = (await c('GET', '/api/me')).data;
  c.enroll = async (name) => (await client()('POST', '/api/ext/enroll', { code: me.joinCode, name }));
  c.joinCode = me.joinCode;
  c.id = db.get('SELECT id FROM orgs WHERE join_code = ?', me.joinCode).id;
  return c;
}
const bearer = (token) => ({ authorization: `Bearer ${token}` });
const webhook = (event, secret = 'whsec_x') => {
  const raw = JSON.stringify(event); const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
  return fetch(`${BASE}/api/stripe/webhook`, { method: 'POST', body: raw, headers: { 'stripe-signature': `t=${t},v1=${v1}` } });
};

test('auth: bad password, duplicate email, foreign origin, logout', async () => {
  const c = await org();
  assert.equal((await client()('POST', '/api/login', { email: 'u1@example.com', password: 'wrong' })).status, 401);
  assert.equal((await client()('POST', '/api/signup', { email: 'U1@example.com', company: 'x', password: 'long enough pw' })).status, 409);
  assert.equal((await c('PUT', '/api/policy', {}, { origin: 'https://evil.example' })).status, 403);
  await c('POST', '/api/logout', {});
  assert.equal((await c('GET', '/api/me')).status, 401);
  assert.equal((await c('POST', '/api/login', { email: 'u1@example.com', password: 'long enough pw' })).status, 200);
});

test('extension events reach the right company, without content', async () => {
  const [a, b] = [await org(), await org()];
  const { token } = (await a.enroll('Ana')).data;
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const event = { id, tool: 'chatgpt', kind: 'text', action: 'block', counts: { payment: 1, bogus: 2 }, text: 'SECRET-TEXT' };
  for (let i = 0; i < 2; i++) assert.equal((await client()('POST', '/api/ext/events', { events: [event, { tool: '__proto__', kind: 'text', action: 'block' }] }, bearer(token))).status, 200);
  const mine = (await a('GET', '/api/overview')).data;
  assert.equal(mine.events.length, 1); // retries do not duplicate
  assert.deepEqual(mine.events[0].counts, { payment: 1 });
  assert.ok(!JSON.stringify(db.all('SELECT * FROM events')).includes('SECRET-TEXT'));
  assert.equal((await b('GET', '/api/overview')).data.events.length, 0);
  const device = (await a('GET', '/api/devices')).data.devices[0];
  await b('DELETE', `/api/devices/${device.id}`, {});
  assert.equal((await a('GET', '/api/devices')).data.devices.length, 1);
  await a('PUT', '/api/tools/deepseek', { decision: 'blocked' });
  assert.equal((await client()('GET', '/api/ext/policy', undefined, bearer(token))).data.tools.deepseek, 'blocked');
  await a('DELETE', `/api/devices/${device.id}`, {});
  assert.equal((await client()('GET', '/api/ext/policy', undefined, bearer(token))).status, 401);
});

test('trial end pauses protection; Stripe checkout, plan change and cancellation', async () => {
  const c = await org();
  const { token } = (await c.enroll('Ana')).data;
  db.run('UPDATE orgs SET trial_ends_at = 1 WHERE id = ?', c.id);
  assert.equal((await c('GET', '/api/overview')).status, 402);
  assert.deepEqual((await client()('GET', '/api/ext/policy', undefined, bearer(token))).data, { active: false });
  assert.equal((await c.enroll('Bo')).status, 402);

  assert.match((await c('POST', '/api/billing/checkout', { plan: 'starter', interval: 'year' })).data.url, /checkout\.stripe/);
  assert.equal(calls.at(-1).p['line_items[0][price_data][unit_amount]'], '16000');
  // Someone else cannot claim this session.
  const other = await org(); db.run('UPDATE orgs SET trial_ends_at = 1 WHERE id = ?', other.id);
  await other('POST', '/api/billing/sync', { sessionId: 'cs_test_1' });
  assert.equal((await other('GET', '/api/me')).data.plan.active, false);

  assert.equal((await webhook({ type: 'checkout.session.completed', data: { object: { subscription: 'sub_1' } } }, 'wrong')).status, 400);
  assert.equal((await webhook({ type: 'checkout.session.completed', data: { object: { subscription: 'sub_1' } } })).status, 200);
  let me = (await c('GET', '/api/me')).data;
  assert.deepEqual([me.plan.plan, me.plan.state, me.billing.interval, me.billing.periodEnd], ['starter', 'active', 'year', 2e12]);
  assert.equal((await c('GET', '/api/events.csv')).status, 402);
  assert.equal((await c('PUT', '/api/slack', { url: 'https://hooks.slack.com/services/T/B/x' })).status, 402);

  assert.match((await c('POST', '/api/billing/checkout', { plan: 'team', interval: 'month' })).data.url, /changed/);
  me = (await c('GET', '/api/me')).data;
  assert.deepEqual([me.plan.plan, me.billing.interval], ['team', 'month']);
  assert.equal((await c('GET', '/api/events.csv')).status, 200);
  assert.equal((await c('PUT', '/api/slack', { url: 'https://169.254.169.254/' })).status, 400);
  assert.equal((await c('POST', '/api/billing/test-activate', { plan: 'team', interval: 'year' })).status, 404);

  sub.status = 'canceled';
  await webhook({ type: 'customer.subscription.deleted', data: { object: { id: 'sub_1' } } });
  assert.equal((await c('GET', '/api/me')).data.plan.active, false);
});

test('invite codes work in any case; replaced codes stop working', async () => {
  const c = await org();
  const enroll = (code) => client()('POST', '/api/ext/enroll', { code, name: 'Ana' });
  assert.equal((await enroll(c.joinCode.toLowerCase())).status, 200);
  await c('POST', '/api/join-code', {});
  assert.equal((await enroll(c.joinCode)).status, 404);
  assert.equal((await enroll('')).status, 404);
});

test('store build carries no company code', async () => {
  const { extensionFiles, zip } = await import('../server/extension.js');
  const files = extensionFiles({ appUrl: 'https://app.example.com' });
  assert.deepEqual(JSON.parse(files['config.json']), { server: 'https://app.example.com', joinCode: null });
  const manifest = JSON.parse(files['manifest.json']);
  for (const f of Object.values(manifest.icons)) assert.ok(files[f]);
  assert.equal(zip(files).subarray(30, 43).toString(), 'manifest.json'); // at the root, as the store requires
});

test('signup is rate limited per visitor', async () => {
  const c = client();
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await c('POST', '/api/signup', { email: 'bad' })).status);
  assert.deepEqual([codes[9], codes[10]], [400, 429]);
});

test('password reset: one use, expires, signs out other sessions, reveals nothing', async () => {
  const c = await org();
  const email = `u${n}@example.com`;
  const anon = client();
  let asked = 0;
  const ask = async () => {
    assert.equal((await anon('POST', '/api/forgot', { email })).status, 200);
    return nextMail(email, /Reset/, asked++);
  };
  assert.deepEqual((await anon('POST', '/api/forgot', { email: 'nobody@example.com' })).data, { ok: true });
  const m = await ask();
  assert.ok(!mail.some((x) => x.to[0] === 'nobody@example.com'));
  const token = linkToken(m);
  assert.ok(!JSON.stringify(db.all('SELECT * FROM password_resets')).includes(token));

  assert.equal((await anon('POST', '/api/reset', { token, password: 'short' })).status, 400);
  const tries = await Promise.all([1, 2].map(() => client()('POST', '/api/reset', { token, password: 'a brand new pw' })));
  assert.deepEqual(tries.map((r) => r.status).sort(), [200, 400]);
  assert.equal((await c('GET', '/api/me')).status, 401);
  assert.equal((await anon('POST', '/api/login', { email, password: 'long enough pw' })).status, 401);
  assert.equal((await anon('POST', '/api/login', { email, password: 'a brand new pw' })).status, 200);

  assert.equal((await anon('GET', '/api/me')).data.needsVerifying, false); // the reset proved the address

  const second = linkToken(await ask());
  db.run('UPDATE password_resets SET expires_at = 1');
  assert.equal((await anon('POST', '/api/reset', { token: second, password: 'another long pw' })).status, 400);
});

test('email verification: works signed out, once; correcting the address kills old links', async () => {
  const c = await org(); const typo = `u${n}@example.com`; const right = `right${n}@example.com`;
  assert.equal((await c('GET', '/api/me')).data.needsVerifying, true);
  assert.equal((await c('GET', '/api/overview')).status, 200); // not locked out meanwhile
  const oldVerify = linkToken(await nextMail(typo, /Confirm/));
  await client()('POST', '/api/forgot', { email: typo });
  const oldReset = linkToken(await nextMail(typo, /Reset/));

  assert.equal((await c('POST', '/api/verify/send', { email: 'u1@example.com' })).status, 409);
  assert.equal((await client()('POST', '/api/verify/send', { email: right })).status, 401);
  assert.equal((await c('POST', '/api/verify/send', { email: right })).status, 200);
  assert.equal((await client()('POST', '/api/verify', { token: oldVerify })).status, 400);
  assert.equal((await client()('POST', '/api/reset', { token: oldReset, password: 'taking it over' })).status, 400);

  const token = linkToken(await nextMail(right, /Confirm/));
  assert.equal((await client()('POST', '/api/verify', { token })).status, 200);
  assert.equal((await client()('POST', '/api/verify', { token })).status, 400);
  const me = (await c('GET', '/api/me')).data;
  assert.deepEqual([me.email, me.needsVerifying], [right, false]);
  assert.equal((await c('POST', '/api/verify/send', { email: 'other@example.com' })).status, 400); // locked once confirmed
});

test('trial emails go out once each, retry after failure, and skip paying companies', async () => {
  const { sendReminders } = await import('../server/reminders.js');
  const DAY = 86_400_000;
  db.run("UPDATE orgs SET status = 'canceled'"); // only the companies below matter
  const c = await org(); const email = `u${n}@example.com`;
  const paid = await org(); db.run("UPDATE orgs SET status = 'active', plan = 'starter' WHERE id = ?", paid.id);
  const trialMail = () => mail.filter((m) => /trial/.test(m.subject)).length;
  const verified = (o) => db.run('UPDATE users SET verified_at = 1 WHERE org_id = ?', o.id);
  verified(c); verified(paid);
  await org(); // never confirmed, so it must get nothing
  const mine = () => mail.filter((m) => m.to[0] === email && /trial/.test(m.subject)).map((m) => m.subject);
  const total = trialMail();
  await sendReminders();
  assert.equal(trialMail(), total); // 7 days left: too early
  const later = Date.now() + 5.5 * DAY;
  mailDown = true; await sendReminders(later); mailDown = false;
  assert.deepEqual(mine(), []);
  await Promise.all([sendReminders(later), sendReminders(later)]);
  assert.deepEqual(mine(), ['Your Blotward trial ends in 2 days']);
  for (const d of [6.5, 7.1, 8]) await sendReminders(Date.now() + d * DAY);
  assert.deepEqual(mine(), ['Your Blotward trial ends in 2 days', 'Your Blotward trial has ended']);
  assert.equal(trialMail(), total + 2, 'nobody else was emailed');
  const old = await org(); verified(old); const seen = trialMail();
  await sendReminders(Date.now() + 30 * DAY);
  assert.equal(trialMail(), seen, 'long-expired trials are left alone');
  assert.ok(old.id && c.id && !mail.some((m) => /Co \d/.test(m.text)));
});

test('deleting a company removes everything it owned and nothing else', async () => {
  const [a, b] = [await org(), await org()];
  for (const c of [a, b]) {
    const { token } = (await c.enroll('Ana')).data;
    await client()('POST', '/api/ext/events', { events: [{ tool: 'chatgpt', kind: 'text', action: 'block', counts: { payment: 1 } }] }, bearer(token));
  }
  db.run('DELETE FROM orgs WHERE id = ?', a.id); // what scripts/delete-account.js runs
  const tables = ['users', 'devices', 'events', 'tool_use'];
  const left = (o) => tables.map((t) => db.get(`SELECT COUNT(*) AS n FROM ${t} WHERE org_id = ?`, o.id).n);
  assert.deepEqual(left(a), [0, 0, 0, 0]);
  assert.deepEqual(left(b), [1, 1, 1, 1]);
  assert.equal(db.all('SELECT 1 FROM sessions WHERE user_id NOT IN (SELECT id FROM users)').length, 0);
});

test('policies stay marked as drafts by default', async () => {
  assert.equal((await client()('GET', '/api/config')).data.legal.effective, undefined);
});

test('seat limit is enforced', async () => {
  const c = await org();
  db.run("UPDATE orgs SET status = 'active', plan = 'starter' WHERE id = ?", c.id);
  for (let i = 0; i < 10; i++) assert.equal((await c.enroll(`P${i}`)).status, 200);
  assert.equal((await c.enroll('P10')).status, 402);
});

test('sample data loads once and clears without touching real data', async () => {
  const c = await org();
  await c.enroll('Real');
  const { policy } = (await c('GET', '/api/me')).data;
  for (let i = 0; i < 2; i++) assert.equal((await c('POST', '/api/onboarding', { size: '2–10', tools: ['chatgpt'], policy, sample: true })).status, 200);
  assert.equal((await c('GET', '/api/overview')).data.events.length, 8);
  await c('DELETE', '/api/sample', {});
  assert.equal((await c('GET', '/api/overview')).data.events.length, 0);
  assert.equal((await c('GET', '/api/devices')).data.devices.length, 1);
});

test('extension download is a valid zip; static files cannot escape public/', async () => {
  const c = await org();
  const zip = Buffer.from(await (await fetch(`${BASE}/join/${c.joinCode}/blotward-extension.zip`)).arrayBuffer());
  const file = join(mkdtempSync(join(tmpdir(), 'ink-')), 'x.zip');
  writeFileSync(file, zip);
  assert.match(execFileSync('unzip', ['-t', file]).toString(), /No errors/);
  for (const p of ['/..%2fpackage.json', '/..%2f..%2fserver%2findex.js', '/%2e%2e/package.json', '/%00.js', '/%E0%A4%A']) {
    const r = await fetch(BASE + p); assert.ok(!(await r.text()).includes('"blotward"'), p); assert.notEqual(r.status, 500, p);
  }
});
