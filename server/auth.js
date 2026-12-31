import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { get, run } from './db.js';

const scryptAsync = promisify(scrypt);
const SESSION_MS = 30 * 86_400_000;
const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const newToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scryptAsync(password, salt, 32, COST)).toString('hex')}`;
}
const DUMMY = await hashPassword(newToken());
/** Takes the same time whether or not the account exists. */
export async function checkPassword(password, stored) {
  const [salt, hash] = (stored || DUMMY).split(':').map((h) => Buffer.from(h, 'hex'));
  return timingSafeEqual(await scryptAsync(password, salt, 32, COST), hash) && !!stored;
}

const secure = (process.env.APP_URL || '').startsWith('https:');
const COOKIE = secure ? '__Host-session' : 'session';
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;

export function startSession(res, userId) {
  const token = newToken();
  run('INSERT INTO sessions VALUES (?, ?, ?)', hashToken(token), userId, Date.now() + SESSION_MS);
  res.setHeader('Set-Cookie', cookie(token, SESSION_MS / 1000));
}
const readCookie = (req) => (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
export function endSession(req, res) {
  const token = readCookie(req);
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
  res.setHeader('Set-Cookie', cookie('', 0));
}
export function currentUser(req) {
  const token = readCookie(req);
  return token && get(
    'SELECT u.id, u.email, u.org_id, u.verified_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
    hashToken(token), Date.now(),
  );
}
export function currentDevice(req) {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  return token && get('SELECT * FROM devices WHERE token_hash = ?', hashToken(token));
}

/** Fixed-window limiter. In-memory, so per process: move to Redis when you run more than one. */
const windows = new Map();
export function allowed(key, max, windowMs) {
  const now = Date.now();
  const w = windows.get(key);
  if (!w || w.until < now) { windows.set(key, { count: 1, until: now + windowMs }); return true; }
  return ++w.count <= max;
}
setInterval(() => { const now = Date.now(); for (const [k, w] of windows) if (w.until < now) windows.delete(k); }, 60_000).unref();
