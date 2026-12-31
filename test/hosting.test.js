import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 3921;
const dir = mkdtempSync(join(tmpdir(), 'ink-host-'));
const env = { PATH: process.env.PATH, PORT, NODE_ENV: 'production', RENDER_EXTERNAL_URL: 'https://inkover.onrender.com', DATABASE_PATH: join(dir, 'inkover.db'), CLIENT_IP_HEADER: 'cf-connecting-ip' };
const backups = () => readdirSync(join(dir, 'backups')).sort();

/** Raw request, because fetch does not allow a custom Host. */
const call = (method, path, { host = 'inkover.onrender.com', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = request({ port: PORT, method, path, headers: { host, origin: 'https://inkover.onrender.com', ...headers } }, (res) => {
    let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
  });
  req.on('error', reject); req.end(body && JSON.stringify(body));
});
async function start() {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env });
  child.log = ''; for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { child.log += d; });
  for (let i = 0; i < 100 && !/is running/.test(child.log); i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(child.log, /is running/, child.log);
  child.stop = () => new Promise((r) => { child.on('exit', r); child.kill('SIGTERM'); });
  return child;
}
const signup = (n) => call('POST', '/api/signup', { headers: { 'cf-connecting-ip': `198.51.100.${n}` }, body: { email: `h${n}@example.com`, company: `H${n}`, password: 'long enough pw' } });
const login = async (n) => (await call('POST', '/api/login', { headers: { 'cf-connecting-ip': '198.51.100.99' }, body: { email: `h${n}@example.com`, password: 'long enough pw' } })).status;
const restore = (...args) => spawnSync(process.execPath, ['scripts/restore.js', ...args], { env, encoding: 'utf8' });

test('production: addresses, redirects, visitors, backups and restore', async () => {
  let app = await start();
  const home = await call('GET', '/');
  assert.equal(home.status, 200);
  assert.ok(home.headers['strict-transport-security']);
  const moved = await call('GET', '//evil.example/x', { host: 'old.example' });
  assert.deepEqual([moved.status, moved.headers.location], [302, 'https://inkover.onrender.com/evil.example/x']);
  assert.equal((await call('GET', '/healthz', { host: '10.0.0.1:3921' })).status, 200); // the host's own health check

  // Twelve visitors through one shared proxy must not use up each other's limit.
  for (let i = 1; i <= 12; i++) {
    const r = await signup(i);
    assert.equal(r.status, 200, r.text);
    assert.match(r.headers['set-cookie'][0], /^__Host-session=.*Secure/);
  }
  assert.match((await call('GET', '/api/ip', { headers: { 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '1.2.3.4' } })).text, /198\.51\.100\.7/);
  assert.equal(await app.stop(), 0);

  // A day later: a new backup, holding those companies.
  assert.equal(backups().length, 1);
  assert.equal(statSync(join(dir, 'backups', backups()[0])).mode & 0o077, 0, 'backups are private');
  const old = new Date(Date.now() - 25 * 3_600_000);
  utimesSync(join(dir, 'backups', backups()[0]), old, old);
  for (let d = 1; d <= 8; d++) { const f = join(dir, 'backups', `inkover-2020-01-0${d}T00-00-00Z.db`); writeFileSync(f, 'old'); utimesSync(f, old, old); }
  writeFileSync(join(dir, 'backups', 'my-notes.txt'), 'keep me');
  await new Promise((r) => setTimeout(r, 1000)); // names have one-second precision
  app = await start();
  assert.equal(backups().filter((f) => f.startsWith('inkover-')).length, 7);
  assert.ok(backups().includes('my-notes.txt'));
  const good = backups().filter((f) => f.startsWith('inkover-')).at(-1);

  await signup(13);
  assert.equal(await login(13), 200);
  assert.match(restore().stdout, new RegExp(good));
  assert.equal(restore('../inkover.db').status, 1);
  assert.notEqual(restore(backups()[0]).status, 0, 'a damaged backup is refused');
  assert.match(restore(good).stdout, /12 companies/);
  assert.equal(await login(13), 200); // nothing changes until the restart
  await app.stop();
  app = await start();
  assert.match(app.log, /Restored/);
  assert.deepEqual([await login(12), await login(13)], [200, 401]);
  assert.ok(readdirSync(dir).some((f) => f.includes('before-restore')));
  await app.stop();
  app = await start();
  assert.doesNotMatch(app.log, /Restored/); // happens once
  await app.stop();
});
