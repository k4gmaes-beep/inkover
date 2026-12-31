// cd test/editors && npm install && npm test   (needs Playwright, see ../e2e.mjs)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extensionFiles } from '../../server/extension.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const PORT = 3914;
const BASE = `http://localhost:${PORT}`;
const bundle = readFileSync(new URL('out.js', import.meta.url), 'utf8').replaceAll('</script', '<\\/script');
const tmp = mkdtempSync(join(tmpdir(), 'ink-editors-'));
const server = spawn(process.execPath, ['server/index.js'], { cwd: fileURLToPath(new URL('../../', import.meta.url)), env: { ...process.env, PORT, APP_URL: BASE, DATABASE_PATH: ':memory:' }, stdio: 'ignore' });
let failed = 0;
let ctx;

const tidy = (t) => t.replace(/\u00a0/g, ' ').replace(/\n+/g, '\n').trim();

async function check(editor, url) {
  await ctx.route(`${url}**`, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8">
    <style>.ql-clipboard{position:absolute;left:-9999px}[contenteditable]{white-space:pre-wrap;min-height:40px}</style>
    <body data-editor="${editor}"><div id="box"></div><button id="go" aria-label="Send message">Go</button><script>${bundle}</script>` }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { failed++; console.log('FAIL', editor, 'page error:', e.message); });
  await page.goto(url);
  await page.waitForTimeout(300);
  const box = page.locator('[contenteditable=true]').first();
  const wait = () => page.waitForTimeout(200);
  const state = async () => tidy(await page.evaluate(() => window.state()));
  const sent = async () => (await page.evaluate(() => window.sent)).map(tidy);
  const reset = async () => { await page.evaluate(() => window.reset()); await box.click(); await wait(); };
  const enter = async () => { await page.keyboard.press('Enter'); await wait(); };
  const button = async (n) => { for (let i = 1; i < n; i++) await page.keyboard.press('Tab'); await enter(); }; // the panel focuses its first button
  const paste = async (text) => { await page.evaluate((t) => navigator.clipboard.writeText(t), text); await box.focus(); await page.keyboard.press('Control+v'); await wait(); };
  const is = (name, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) { failed++; console.log('FAIL', editor, name, JSON.stringify(got), 'wanted', JSON.stringify(want)); }
  };

  await reset(); await paste('hello'); is('clean paste', await state(), 'hello');
  await reset(); await page.keyboard.type('Hi  you'); for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await paste('a@b.com'); is('pastes at the cursor', await state(), 'Hi [EMAIL_1] you');
  await reset(); await paste('one a@b.com\ntwo\nthree'); is('lines kept', await state(), 'one [EMAIL_1]\ntwo\nthree'); is('lines not sent', await sent(), []);
  await reset(); await page.keyboard.type('Hi '); await paste('card 4242 4242 4242 4242'); is('blocked', await state(), 'Hi');
  await button(1); is('pasted with it removed', await state(), 'Hi card [CARD_1]');
  await reset(); await paste('about Falcon'); is('asks first', await state(), ''); await button(2); is('paste anyway', await state(), 'about Falcon');
  await reset(); await page.keyboard.type('ssn 219-09-9999 end'); await enter(); is('typed, Enter held', await sent(), []);
  await button(1); is('typed, removed', await state(), 'ssn [SSN_1] end');
  await box.focus(); await enter(); is('then sends', await sent(), ['ssn [SSN_1] end']);
  await reset(); await page.keyboard.type('line a@b.com'); await page.keyboard.press('Shift+Enter'); await page.keyboard.type('next'); await page.click('#go'); await wait();
  is('Send button held', await sent(), []); await button(1); is('typed lines, removed', (await state()).replace('\n', ' '), 'line [EMAIL_1] next');
  await page.close();
  console.log('checked', editor);
}

try {
  for (let i = 0; i < 50 && !(await fetch(`${BASE}/healthz`).catch(() => 0)); i++) await new Promise((r) => setTimeout(r, 100));
  const signup = await fetch(`${BASE}/api/signup`, { method: 'POST', headers: { origin: BASE }, body: JSON.stringify({ email: 'a@b.test', company: 'Co', password: 'long enough pw' }) });
  const headers = { origin: BASE, cookie: signup.headers.get('set-cookie').split(';')[0] };
  const me = await (await fetch(`${BASE}/api/me`, { headers })).json();
  await fetch(`${BASE}/api/policy`, { method: 'PUT', headers, body: JSON.stringify({ ...me.policy, keywords: ['Falcon'] }) });
  const dir = join(tmp, 'ext'); mkdirSync(join(dir, 'icons'), { recursive: true });
  for (const [name, data] of Object.entries(extensionFiles({ appUrl: BASE, joinCode: me.joinCode }))) writeFileSync(join(dir, name), data);
  ctx = await chromium.launchPersistentContext(join(tmp, 'profile'), { channel: 'chromium', headless: true, permissions: ['clipboard-read', 'clipboard-write'], args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`] });
  ctx.setDefaultTimeout(5000);
  const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const popup = await ctx.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  await popup.fill('#name', 'T'); await popup.check('#agree'); await popup.click('button'); await popup.waitForSelector('text=Protection is on');
  // One at a time: they share the clipboard and keyboard focus.
  await check('prosemirror', 'https://chatgpt.com/');
  await check('lexical', 'https://www.perplexity.ai/');
  await check('quill', 'https://gemini.google.com/');
} catch (err) { failed++; console.error(err.message); } finally { await ctx?.close(); server.kill(); }
console.log(failed ? `${failed} failed` : 'editors passed');
process.exit(failed ? 1 : 0);
