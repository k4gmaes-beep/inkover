import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

if (existsSync('.env')) process.loadEnvFile('.env'); // real environment variables take precedence
const PORT = Number(process.env.PORT || 3000);
// On Render the public address is provided, so the first deploy works before you add a domain.
const APP_URL = (process.env.APP_URL ||= process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const production = process.env.NODE_ENV === 'production';
if (production && !APP_URL.startsWith('https:')) throw new Error('Set APP_URL to your https:// address in production.');
if (process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_WEBHOOK_SECRET) {
  const msg = 'STRIPE_WEBHOOK_SECRET is not set: renewals and cancellations will not be noticed.';
  if (production) throw new Error(msg);
  console.warn(msg);
}

// Imported after the environment is ready.
const { get, db } = await import('./db.js');
const { routes, cleanUp, HttpError } = await import('./api.js');
const { validSignature, handleWebhook, demoBilling } = await import('./billing.js');
const { backUp } = await import('./backup.js');
const { sendReminders } = await import('./reminders.js');
const { extensionFiles, zip } = await import('./extension.js');

const ROOT = fileURLToPath(new URL('../public/', import.meta.url));
const SHARED = { '/detect.js': '../extension/detect.js', '/tools.js': '../extension/tools.js' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
const HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  ...(APP_URL.startsWith('https:') && { 'strict-transport-security': 'max-age=31536000' }),
};

const json = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
};

async function readBody(req, limit = 256 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    if ((size += c.length) > limit) throw new HttpError(413, 'That request is too large.');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

/**
 * The visitor's address, used only for rate limits. Behind Cloudflare (Render included) set
 * CLIENT_IP_HEADER=cf-connecting-ip: the last X-Forwarded-For entry there is a proxy shared by
 * everyone. Behind a single proxy of your own, TRUST_PROXY=1 uses the address it added.
 */
const IP_HEADER = process.env.CLIENT_IP_HEADER?.toLowerCase();
const clientIp = (req) => (IP_HEADER && req.headers[IP_HEADER]?.trim()) || (process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;

function findRoute(method, path) {
  const exact = routes[`${method} ${path}`];
  if (exact) return { handler: exact };
  const cut = path.lastIndexOf('/');
  const handler = routes[`${method} ${path.slice(0, cut)}/:id`];
  return handler && { handler, id: decodeURIComponent(path.slice(cut + 1)) };
}

async function api(req, res, path) {
  if (path === '/api/stripe/webhook' && req.method === 'POST') {
    const raw = await readBody(req, 1024 * 1024);
    if (!validSignature(raw, req.headers['stripe-signature'])) throw new HttpError(400, 'Invalid signature.');
    await handleWebhook(JSON.parse(raw)); // a failure returns 500 and Stripe retries
    return json(res, 200, { received: true });
  }
  const route = findRoute(req.method, path);
  if (!route) throw new HttpError(404, 'Not found.');
  let body = {};
  if (req.method !== 'GET') {
    // CSRF: browsers always send Origin on these methods. Extension calls carry no cookie.
    if (!path.startsWith('/api/ext/') && req.headers.origin !== APP_URL) throw new HttpError(403, `Open the app at ${APP_URL}.`);
    const raw = await readBody(req);
    try { body = raw.length ? JSON.parse(raw) : {}; } catch { throw new HttpError(400, 'Invalid JSON.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Invalid JSON.');
  }
  const result = await route.handler({ req, res, body, id: route.id, ip: clientIp(req), appUrl: APP_URL });
  if (!res.writableEnded) json(res, 200, result);
}

function page(req, res, path) {
  const zipFor = /^\/join\/([A-Z0-9]{10})\/blotward-extension\.zip$/.exec(path);
  if (zipFor) {
    if (!get('SELECT 1 AS x FROM orgs WHERE join_code = ?', zipFor[1])) throw new HttpError(404, 'This invite link is no longer valid.');
    res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="blotward-extension.zip"', 'cache-control': 'no-store' });
    return res.end(zip(extensionFiles({ appUrl: APP_URL, joinCode: zipFor[1] }), 'blotward-extension'));
  }
  let file = SHARED[path] ? fileURLToPath(new URL(SHARED[path], import.meta.url)) : join(ROOT, normalize(path));
  const isAsset = !!extname(path);
  if (!SHARED[path] && (!isAsset || !file.startsWith(ROOT))) file = join(ROOT, 'index.html');
  if (!existsSync(file) || !statSync(file).isFile()) throw new HttpError(404, 'Not found.');
  const ext = extname(file);
  res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream', 'cache-control': ext === '.woff2' ? 'public, max-age=31536000' : 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
}

export const server = createServer(async (req, res) => {
  for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
  try {
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { throw new HttpError(400, 'Bad address.'); }
    if (path === '/healthz') { get('SELECT 1 AS ok'); return json(res, 200, { ok: true }); }
    if (path.startsWith('/api/')) return await api(req, res, path);
    if (production && req.headers.host !== new URL(APP_URL).host) { // e.g. the host's own address, once you have a domain
      res.writeHead(302, { location: APP_URL + req.url.replace(/^\/+/, '/') });
      return res.end();
    }
    if (!['GET', 'HEAD'].includes(req.method)) throw new HttpError(405, 'Method not allowed.');
    page(req, res, path);
  } catch (err) {
    if (!err.status) console.error(err);
    if (res.headersSent) return res.destroy();
    json(res, err.status || 500, { error: err.status ? err.message : 'Something went wrong on our side. Please try again.' });
  }
});

cleanUp();
setInterval(cleanUp, 6 * 3_600_000).unref();
const remind = () => sendReminders().catch((err) => console.error('trial reminders failed', err));
remind();
setInterval(remind, 3_600_000).unref();
if (production && process.env.DATABASE_PATH !== ':memory:') {
  const daily = () => {
    try { const name = backUp(db); if (name) console.log(`Backup saved: ${name}`); } catch (err) { console.error('BACKUP FAILED', err.message); }
  };
  daily();
  setInterval(daily, 3_600_000).unref(); // checks hourly, saves once a day
}
server.listen(PORT, () => {
  console.log(`Blotward is running at ${APP_URL}`);
  if (demoBilling) console.log('No STRIPE_SECRET_KEY: checkout is simulated and no card is charged.');
});
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(() => { db.close(); process.exit(0); }); server.closeIdleConnections(); });
