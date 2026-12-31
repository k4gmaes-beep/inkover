import { randomUUID, randomInt } from 'node:crypto';
import '../extension/detect.js';
import '../extension/tools.js';
import { all, get, run, tx } from './db.js';
import { allowed, checkPassword, currentDevice, currentUser, endSession, hashPassword, hashToken, newToken, startSession } from './auth.js';
import { access, PLANS, TRIAL_DAYS } from './plans.js';
import * as billing from './billing.js';
import { emailReady, sendReset, sendVerify } from './email.js';
import { clearSample, hasSample, loadSample } from './sample.js';

const { ACTIONS, CATEGORIES, DEFAULT_POLICY } = globalThis.BlotwardDetect;
const { TOOLS } = globalThis.BlotwardTools;
const DAY = 86_400_000;
const { LEGAL_NAME, LEGAL_ADDRESS, CONTACT_EMAIL, GOVERNING_LAW, HOSTING, POLICIES_EFFECTIVE } = process.env;
const legal = { name: LEGAL_NAME, address: LEGAL_ADDRESS, email: CONTACT_EMAIL, law: GOVERNING_LAW, host: HOSTING, effective: POLICIES_EFFECTIVE };
const missing = Object.keys(legal).filter((k) => k !== 'effective' && !legal[k]);
// A half-filled policy must never look final.
if (legal.effective && missing.length) throw new Error(`POLICIES_EFFECTIVE is set, but these policy details are empty: ${missing.join(', ')}. See .env.example.`);
if (!legal.effective && process.env.NODE_ENV === 'production') console.warn('The privacy policy and terms are still marked as drafts. See .env.example.');

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, message, status = 400) => { if (!ok) throw new HttpError(status, message); };
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const needPassword = (p) => need(typeof p === 'string' && p.length >= 10 && p.length <= 200, 'Use a password with at least 10 characters.');
const needEmail = (e) => need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e), 'Enter a valid email address.');
const newJoinCode = () => Array.from({ length: 10 }, () => 'ABCDEFGHJKMNPQRSTVWXYZ23456789'[randomInt(30)]).join('');

// ---------- helpers ----------
function admin(ctx, { paid = false } = {}) {
  const user = currentUser(ctx.req);
  need(user, 'Please log in.', 401);
  const org = get('SELECT * FROM orgs WHERE id = ?', user.org_id);
  const plan = access(org);
  if (paid) need(plan.active, 'Your trial has ended. Choose a plan to continue.', 402);
  return { user, org, plan };
}
function cleanPolicy(input) {
  const rules = {};
  for (const c of Object.keys(CATEGORIES)) {
    rules[c] = input?.rules?.[c];
    need(ACTIONS.includes(rules[c]), 'Choose an action for every category.');
  }
  need(Array.isArray(input.keywords), 'Your own terms must be a list.');
  const keywords = [...new Set(input.keywords.map((k) => str(k, 80)).filter((k) => k.length >= 2))];
  need(keywords.length <= 200, 'You can list up to 200 terms.');
  need(['allow', 'block'].includes(input.files), 'Choose what happens to file uploads.');
  return { rules, keywords, files: input.files };
}
const seatsUsed = (orgId) => get('SELECT COUNT(*) AS n FROM devices WHERE org_id = ? AND sample = 0', orgId).n;
const events = (orgId, days, limit) => all(
  `SELECT e.id, e.tool, e.kind, e.action, e.counts, e.created_at, d.name AS person
   FROM events e JOIN devices d ON d.id = e.device_id
   WHERE e.org_id = ? AND e.created_at > ? ORDER BY e.created_at DESC LIMIT ?`, orgId, Date.now() - days * DAY, limit,
).map((e) => ({ ...e, counts: JSON.parse(e.counts) }));
function toolList(orgId) {
  const decisions = Object.fromEntries(all('SELECT tool, decision FROM tool_decisions WHERE org_id = ?', orgId).map((r) => [r.tool, r.decision]));
  const used = Object.fromEntries(all('SELECT tool, COUNT(*) AS people, MAX(last_seen) AS last_seen FROM tool_use WHERE org_id = ? GROUP BY tool', orgId).map((r) => [r.tool, r]));
  return Object.entries(TOOLS).map(([key, t]) => ({
    key, name: t.name, decision: decisions[key] || 'undecided', people: used[key]?.people || 0, lastSeen: used[key]?.last_seen || null,
  }));
}
/** Emails a confirmation link. Not awaited: a slow email provider must not hold up signup. */
function startVerification(userId, email) {
  if (!emailReady) return;
  const token = newToken();
  run('INSERT INTO email_verifications VALUES (?, ?, ?, ?)', hashToken(token), userId, email, Date.now() + 3 * DAY);
  sendVerify(email, token).catch((err) => console.error('verification email failed', err.message));
}
function setDecision(orgId, tool, decision) {
  if (decision === 'undecided') run('DELETE FROM tool_decisions WHERE org_id = ? AND tool = ?', orgId, tool);
  else run('INSERT INTO tool_decisions VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET decision = excluded.decision', orgId, tool, decision);
}
function sendSlack(org, device, blocked) {
  const lines = blocked.map((e) => `Blocked in ${TOOLS[e.tool].name}: ${Object.keys(e.counts).map((c) => CATEGORIES[c].noun).join(', ') || (e.kind === 'file' ? 'file upload' : 'unapproved tool')}`);
  const name = device.name.replace(/[<>&*_`]/g, '');
  fetch(org.slack_webhook, {
    method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ text: `*Blotward* · ${name}\n${lines.join('\n')}` }),
  }).catch((err) => console.error('slack alert failed', err.message));
}

// ---------- routes ----------
export const routes = {
  'GET /api/config': () => ({ plans: PLANS, trialDays: TRIAL_DAYS, testCheckout: billing.demoBilling, storeUrl: process.env.EXTENSION_STORE_URL || null, legal, payments: billing.paymentMode, email: emailReady }),
  /** Tells a visitor their own address, so `npm run check-live` can confirm visitors are told apart. */
  'GET /api/ip': ({ ip }) => ({ ip }),

  async 'POST /api/signup'({ body, ip, res }) {
    need(allowed(`signup:${ip}`, 10, 3_600_000), 'Too many attempts. Try again in an hour.', 429);
    const email = str(body.email, 254).toLowerCase();
    const company = str(body.company, 80);
    need(company, 'Enter your company name.');
    needEmail(email);
    needPassword(body.password);
    need(!get('SELECT 1 AS x FROM users WHERE email = ?', email), 'An account with this email already exists. Log in instead.', 409);
    const hash = await hashPassword(body.password);
    const [orgId, userId, now] = [randomUUID(), randomUUID(), Date.now()];
    try {
      tx(() => {
        run('INSERT INTO orgs (id, name, trial_ends_at, join_code, policy, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          orgId, company, now + TRIAL_DAYS * DAY, newJoinCode(), JSON.stringify(DEFAULT_POLICY), now);
        run('INSERT INTO users (id, org_id, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)', userId, orgId, email, hash, now);
      });
    } catch (err) {
      if (/UNIQUE/.test(err.message)) throw new HttpError(409, 'An account with this email already exists. Log in instead.');
      throw err;
    }
    startVerification(userId, email);
    startSession(res, userId);
    return { ok: true };
  },

  async 'POST /api/login'({ body, ip, res }) {
    const email = str(body.email, 254).toLowerCase();
    need(allowed(`login:${ip}`, 30, 900_000) && allowed(`login:${email}`, 10, 900_000), 'Too many attempts. Try again in 15 minutes.', 429);
    const user = get('SELECT * FROM users WHERE email = ?', email);
    need(await checkPassword(String(body.password || '').slice(0, 200), user?.password_hash), 'That email and password do not match.', 401);
    startSession(res, user.id);
    return { ok: true };
  },

  'POST /api/forgot'({ body, ip }) {
    need(emailReady, 'Password reset email is not set up on this server yet. Contact support.', 503);
    const email = str(body.email, 254).toLowerCase();
    need(allowed(`forgot:${ip}`, 20, 3_600_000), 'Too many attempts. Try again in an hour.', 429);
    const user = get('SELECT id, email FROM users WHERE email = ?', email);
    // Same answer either way, and not awaited, so neither the reply nor its timing shows who has an account.
    if (user && allowed(`forgot:${email}`, 3, 3_600_000)) {
      const token = newToken();
      run('INSERT INTO password_resets VALUES (?, ?, ?)', hashToken(token), user.id, Date.now() + 3_600_000);
      sendReset(user.email, token).catch((err) => console.error('reset email failed', err.message));
    }
    return { ok: true };
  },
  async 'POST /api/reset'({ body, ip, res }) {
    need(allowed(`reset:${ip}`, 30, 3_600_000), 'Too many attempts. Try again in an hour.', 429);
    needPassword(body.password);
    const token = hashToken(str(body.token, 100));
    const find = () => get('SELECT user_id FROM password_resets WHERE token_hash = ? AND expires_at > ?', token, Date.now());
    const expired = 'This link has expired or was already used. Ask for a new one.';
    need(find(), expired);
    const hash = await hashPassword(body.password);
    const userId = tx(() => {
      const row = find(); // checked again: another request may have used it meanwhile
      need(row, expired);
      // The link arrived in their inbox, which also proves the address is theirs.
      run('UPDATE users SET password_hash = ?, verified_at = COALESCE(verified_at, ?) WHERE id = ?', hash, Date.now(), row.user_id);
      run('DELETE FROM password_resets WHERE user_id = ?', row.user_id);
      run('DELETE FROM sessions WHERE user_id = ?', row.user_id); // signs out everywhere
      return row.user_id;
    });
    startSession(res, userId);
    return { ok: true };
  },

  // Works signed out too, since the email may be opened on another device.
  'POST /api/verify'({ body, ip }) {
    need(allowed(`verify:${ip}`, 30, 3_600_000), 'Too many attempts. Try again in an hour.', 429);
    return tx(() => {
      const row = get(
        `SELECT v.user_id FROM email_verifications v JOIN users u ON u.id = v.user_id AND u.email = v.email
         WHERE v.token_hash = ? AND v.expires_at > ?`, hashToken(str(body.token, 100)), Date.now(),
      );
      need(row, 'This link has expired or was already used.');
      run('UPDATE users SET verified_at = COALESCE(verified_at, ?) WHERE id = ?', Date.now(), row.user_id);
      run('DELETE FROM email_verifications WHERE user_id = ?', row.user_id);
      return { ok: true };
    });
  },
  /** Sends a new link, first correcting the address if a different one is given. */
  'POST /api/verify/send'(ctx) {
    const { user } = admin(ctx);
    need(!user.verified_at, 'Your email is already confirmed.');
    need(emailReady, 'Email is not set up on this server yet.', 503);
    const email = str(ctx.body.email, 254).toLowerCase();
    needEmail(email);
    need(allowed(`verify-send:${user.id}`, 5, 3_600_000), 'Too many emails sent. Try again in an hour.', 429);
    if (email !== user.email) {
      need(!get('SELECT 1 AS x FROM users WHERE email = ?', email), 'Another account already uses that email.', 409);
      tx(() => { // links sent to the old address must stop working
        run('UPDATE users SET email = ? WHERE id = ?', email, user.id);
        run('DELETE FROM password_resets WHERE user_id = ?', user.id);
        run('DELETE FROM email_verifications WHERE user_id = ?', user.id);
      });
    }
    startVerification(user.id, email);
    return { ok: true };
  },

  'POST /api/logout'({ req, res }) { endSession(req, res); return { ok: true }; },

  'GET /api/me'(ctx) {
    const { user, org, plan } = admin(ctx);
    return {
      email: user.email, needsVerifying: emailReady && !user.verified_at, company: org.name, onboarded: !!org.onboarded, joinCode: org.join_code, plan,
      policy: JSON.parse(org.policy), slackConnected: !!org.slack_webhook, seatsUsed: seatsUsed(org.id), sample: hasSample(org.id),
      billing: { interval: org.billing_interval, periodEnd: org.period_end, cancelling: !!org.cancel_at_period_end, portal: !!org.stripe_customer_id },
    };
  },

  'POST /api/onboarding'(ctx) {
    const { org } = admin(ctx, { paid: true });
    const { body } = ctx;
    const policy = cleanPolicy(body.policy);
    const approved = Array.isArray(body.tools) ? body.tools.filter((t) => Object.hasOwn(TOOLS, t)) : [];
    tx(() => {
      run('UPDATE orgs SET size = ?, policy = ?, onboarded = 1 WHERE id = ?', str(body.size, 20), JSON.stringify(policy), org.id);
      approved.forEach((t) => setDecision(org.id, t, 'approved'));
    });
    if (body.sample) loadSample(org.id);
    return { ok: true };
  },

  'GET /api/overview'(ctx) {
    const { org, plan } = admin(ctx, { paid: true });
    return { tools: toolList(org.id), events: events(org.id, plan.historyDays, 200) };
  },

  'PUT /api/policy'(ctx) {
    const { org } = admin(ctx, { paid: true });
    run('UPDATE orgs SET policy = ? WHERE id = ?', JSON.stringify(cleanPolicy(ctx.body)), org.id);
    return { ok: true };
  },

  'PUT /api/tools/:id'(ctx) {
    const { org } = admin(ctx, { paid: true });
    need(Object.hasOwn(TOOLS, ctx.id), 'Unknown tool.', 404);
    need(['approved', 'blocked', 'undecided'].includes(ctx.body.decision), 'Choose approve or block.');
    setDecision(org.id, ctx.id, ctx.body.decision);
    return { ok: true };
  },

  'GET /api/devices'(ctx) { // like DELETE below, works after the trial so a team can shrink to fit Starter
    const { org } = admin(ctx);
    return {
      devices: all(
        `SELECT d.id, d.name, d.last_seen AS lastSeen, d.sample, GROUP_CONCAT(u.tool) AS tools
         FROM devices d LEFT JOIN tool_use u ON u.device_id = d.id WHERE d.org_id = ? GROUP BY d.id ORDER BY d.name`, org.id,
      ).map((d) => ({ ...d, tools: d.tools ? d.tools.split(',') : [] })),
    };
  },
  'DELETE /api/devices/:id'(ctx) {
    const { org } = admin(ctx);
    run('DELETE FROM devices WHERE id = ? AND org_id = ?', ctx.id, org.id);
    return { ok: true };
  },
  'POST /api/join-code'(ctx) {
    const { org } = admin(ctx, { paid: true });
    run('UPDATE orgs SET join_code = ? WHERE id = ?', newJoinCode(), org.id);
    return { ok: true };
  },
  'DELETE /api/sample'(ctx) { clearSample(admin(ctx).org.id); return { ok: true }; },

  'PUT /api/slack'(ctx) {
    const { org, plan } = admin(ctx, { paid: true });
    const url = str(ctx.body.url, 300);
    if (url) {
      need(plan.slack, 'Slack alerts are part of the Team plan.', 402);
      need(/^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+$/.test(url), 'Paste a Slack incoming webhook URL. It starts with https://hooks.slack.com/services/.');
    }
    run('UPDATE orgs SET slack_webhook = ? WHERE id = ?', url || null, org.id);
    return { ok: true };
  },

  'GET /api/events.csv'(ctx) {
    const { org, plan } = admin(ctx, { paid: true });
    need(plan.csv, 'CSV export is part of the Team plan.', 402);
    // A leading apostrophe stops spreadsheets treating a name as a formula.
    const cell = (v) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;
    const rows = events(org.id, plan.historyDays, 100_000).map((e) => [
      new Date(e.created_at).toISOString(), e.person, TOOLS[e.tool]?.name || e.tool, e.kind, e.action,
      Object.entries(e.counts).map(([c, n]) => `${CATEGORIES[c].label}: ${n}`).join('; '),
    ]);
    ctx.res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="blotward-events.csv"' });
    ctx.res.end([['Time', 'Person', 'Tool', 'Kind', 'Action', 'Found'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n'));
  },

  // ---------- billing ----------
  async 'POST /api/billing/checkout'(ctx) {
    const { user, org } = admin(ctx);
    const { plan, interval } = ctx.body;
    need(Object.hasOwn(PLANS, plan) && ['month', 'year'].includes(interval), 'Choose a plan.');
    const seats = seatsUsed(org.id);
    need(seats <= PLANS[plan].seats, `You have ${seats} people connected and ${PLANS[plan].name} covers ${PLANS[plan].seats}. Remove some people or choose Team.`);
    return billing.checkout({ org, email: user.email, plan, interval, appUrl: ctx.appUrl });
  },
  async 'POST /api/billing/sync'(ctx) { await billing.syncCheckout(admin(ctx).org, str(ctx.body.sessionId, 200)); return { ok: true }; },
  async 'POST /api/billing/portal'(ctx) { return billing.portal(admin(ctx).org, ctx.appUrl); },
  'POST /api/billing/test-activate'(ctx) {
    need(billing.demoBilling, 'Not found.', 404);
    const { org } = admin(ctx);
    const { plan, interval } = ctx.body;
    need(Object.hasOwn(PLANS, plan) && ['month', 'year'].includes(interval), 'Choose a plan.');
    billing.activateDemo(org.id, plan, interval);
    return { ok: true };
  },

  // ---------- browser extension ----------
  'GET /api/join/:id'({ id, ip }) {
    need(allowed(`join:${ip}`, 60, 900_000), 'Too many attempts. Try again later.', 429);
    const org = get('SELECT name FROM orgs WHERE join_code = ?', id);
    need(org, 'This invite link is no longer valid. Ask your admin for a new one.', 404);
    return { company: org.name };
  },
  'POST /api/ext/enroll'({ body, ip }) {
    need(allowed(`enroll:${ip}`, 60, 900_000), 'Too many attempts. Try again later.', 429);
    const name = str(body.name, 80);
    need(name, 'Enter your name.');
    const org = get('SELECT * FROM orgs WHERE join_code = ?', str(body.code, 20).toUpperCase());
    need(org, 'That invite code does not work. Check it, or ask your admin for the current one.', 404);
    const plan = access(org);
    need(plan.active, 'Your company does not have an active Blotward plan.', 402);
    need(seatsUsed(org.id) < plan.seats, `Your company's plan is full (${plan.seats} people). Ask your admin to upgrade or remove someone.`, 402);
    const token = newToken();
    run('INSERT INTO devices VALUES (?, ?, ?, ?, ?, ?, 0)', randomUUID(), org.id, name, hashToken(token), Date.now(), Date.now());
    return { token, company: org.name };
  },
  'GET /api/ext/policy'({ req }) {
    const device = currentDevice(req);
    need(device, 'This browser is not connected.', 401);
    const org = get('SELECT * FROM orgs WHERE id = ?', device.org_id);
    run('UPDATE devices SET last_seen = ? WHERE id = ?', Date.now(), device.id);
    if (!access(org).active) return { active: false };
    const tools = Object.fromEntries(all('SELECT tool, decision FROM tool_decisions WHERE org_id = ?', org.id).map((r) => [r.tool, r.decision]));
    return { active: true, ...JSON.parse(org.policy), tools };
  },
  'POST /api/ext/events'({ req, body }) {
    const device = currentDevice(req);
    need(device, 'This browser is not connected.', 401);
    const org = get('SELECT * FROM orgs WHERE id = ?', device.org_id);
    const plan = access(org);
    if (!plan.active) return { ok: true };
    need(Array.isArray(body.events) && body.events.length <= 50, 'Send up to 50 events.');
    const now = Date.now();
    const accepted = [];
    tx(() => {
      for (const e of body.events) {
        // Only known fields are kept, so content cannot be stored even by accident.
        if (!Object.hasOwn(TOOLS, e?.tool) || !['visit', 'text', 'file'].includes(e.kind) || !['allow', 'redact', 'block', 'override'].includes(e.action)) continue;
        const counts = {};
        for (const c of Object.keys(CATEGORIES)) if (Number.isInteger(e.counts?.[c]) && e.counts[c] > 0) counts[c] = Math.min(e.counts[c], 9999);
        const at = Number.isFinite(e.at) ? Math.max(now - 7 * DAY, Math.min(e.at, now)) : now;
        run('INSERT INTO tool_use VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET last_seen = MAX(last_seen, excluded.last_seen)', org.id, device.id, e.tool, at);
        if (e.kind === 'visit' && e.action === 'allow') continue; // use is tracked above; nothing was caught
        const added = run('INSERT OR IGNORE INTO events VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          /^[0-9a-f-]{36}$/.test(e.id) ? e.id : randomUUID(), org.id, device.id, e.tool, e.kind, e.action, JSON.stringify(counts), at).changes;
        if (added) accepted.push({ tool: e.tool, kind: e.kind, action: e.action, counts });
      }
      run('UPDATE devices SET last_seen = ? WHERE id = ?', now, device.id);
    });
    const blocked = accepted.filter((e) => e.action === 'block');
    if (plan.slack && org.slack_webhook && blocked.length) sendSlack(org, device, blocked);
    return { ok: true };
  },
};

/** Housekeeping: expired sessions, and events past the longest history any plan offers. */
export function cleanUp() {
  run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
  run('DELETE FROM password_resets WHERE expires_at < ?', Date.now());
  run('DELETE FROM email_verifications WHERE expires_at < ?', Date.now());
  run('DELETE FROM events WHERE created_at < ?', Date.now() - 366 * DAY);
}
