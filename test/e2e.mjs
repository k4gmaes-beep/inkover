// Loads the real extension in Chromium against stand-in AI pages. Needs Playwright:
//   npm i --no-save playwright && npx playwright install chromium && node test/e2e.mjs
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 3911; const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'ink-e2e-'));
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, PORT, APP_URL: BASE, DATABASE_PATH: join(tmp, 'x.db') }, stdio: ['ignore', 'pipe', 'inherit'] });
let output = ''; server.stdout.on('data', (d) => { output += d; });
const errors = [];
let ctx; let store;
try {
  for (let i = 0; i < 50 && !(await fetch(`${BASE}/healthz`).catch(() => 0)); i++) await new Promise((r) => setTimeout(r, 100));

  // ---- web app ----
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  page.setDefaultTimeout(8000); page.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }); };
  const narrow = async (name) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 0) errors.push(`${name} overflows a phone by ${over}px`);
    await shot(`${name}-phone`);
    await page.setViewportSize({ width: 1280, height: 900 });
  };
  for (const [path, title] of [['privacy', 'Privacy policy'], ['terms', 'Terms of service']]) {
    await page.goto(`${BASE}/${path}`); await page.waitForSelector(`h1:text-is("${title}")`);
    assert.ok(await page.isVisible('text=Draft. Not in force')); await shot(path); await narrow(path);
  }
  await page.goto(BASE); await page.waitForSelector('.inked'); await page.evaluate(() => document.fonts.ready);
  await shot('landing'); await narrow('landing');
  await page.goto(`${BASE}/accountants`); await page.waitForSelector('.inked');
  const cleaned = await page.textContent('#demo-out');
  for (const token of ['EIN 1', 'SSN 1', 'ROUTING 1', 'BANK ACCOUNT 1', 'EMAIL 1']) assert.ok(cleaned.includes(token), token);
  assert.ok(!/\d{6}/.test(cleaned), cleaned); await shot('accountants'); await narrow('accountants');
  await page.goto(BASE); await page.waitForSelector('.inked');
  await page.click('text=Start 7-day free trial >> nth=0');
  await page.waitForSelector('text=Early preview.'); await shot('signup');
  await page.fill('#company', 'Alder <b>& Co'); await page.fill('#email', 'sam@alder.test'); await page.fill('#password', 'long enough pw');
  await page.click('button.main');
  await page.waitForSelector('text=Step 1 of 4'); await shot('onboarding-1'); await narrow('onboarding-1');
  await page.click('text=Continue'); await page.fill('#keywords', 'Project Falcon'); await shot('onboarding-2'); await page.click('text=Continue');
  await page.fill('#demo-in', 'Ask about project falcon'); assert.match(await page.textContent('#demo-out'), /CONFIDENTIAL 1/); await shot('onboarding-3');
  await page.click('#next'); await page.waitForSelector('text=Step 4 of 4'); await shot('onboarding-4');
  await page.click('text=Go to my dashboard'); await page.waitForSelector('.feed'); await shot('activity'); await narrow('activity');
  for (const t of ['Rules', 'People', 'Report', 'Billing']) { await page.click(`.tabs >> text=${t}`); await page.waitForSelector(`h1:text-is("${t}")`); await shot(t.toLowerCase()); await narrow(t.toLowerCase()); }
  // A live server before Stripe and email are connected: no dead ends.
  await page.route('**/api/config', async (r) => { const res = await r.fetch(); await r.fulfill({ json: { ...(await res.json()), testCheckout: false, payments: 'off', email: false } }); });
  await page.goto(`${BASE}/app/billing`); await page.waitForSelector('text=Paid plans aren’t open yet.');
  assert.ok(await page.isDisabled('[data-plan=starter]')); await shot('billing-preview');
  await page.goto(`${BASE}/forgot`); await page.waitForSelector('text=Password resets by email aren’t available yet'); assert.equal(await page.isVisible('#email'), false);
  await page.unroute('**/api/config'); await page.goto(`${BASE}/app/billing`);
  await page.click('text=Choose Starter'); await page.waitForSelector('text=No card is charged'); await page.click('#pay');
  await page.waitForSelector('text=at $160 per year');
  await page.click('.tabs >> text=People'); await page.waitForSelector('#link');
  const link = await page.inputValue('#link');
  // This reloads the page, and the text can already be there before it does.
  await Promise.all([page.waitForEvent('load'), page.click('#clear-sample')]); await page.waitForSelector('text=0 people of 10');

  // ---- confirm the address from the email printed at signup ----
  await page.goto(`${BASE}/app`); await page.click('text=Didn’t get the email?'); await page.waitForSelector('text=Send again');
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'confirm.png') });
  await page.click('text=Send again'); await page.waitForSelector('text=Sent to sam@alder.test');
  await page.goto(output.match(/http\S+\/verify#\S+/g).at(-1)); await page.click('button:text-is("Confirm email")');
  await page.waitForSelector('text=Email confirmed.'); assert.equal(await page.isVisible('text=Please confirm'), false);

  // ---- password reset, with the link taken from the email printed in development ----
  const guest = await (await browser.newContext()).newPage();
  guest.setDefaultTimeout(8000); guest.on('pageerror', (e) => errors.push(e.message));
  await guest.goto(`${BASE}/login`); await guest.click('text=Forgot your password?'); await guest.waitForSelector('text=Reset your password');
  await guest.fill('#email', 'sam@alder.test'); await guest.click('text=Send link'); await guest.waitForSelector('text=Check your email');
  if (SHOTS) await guest.screenshot({ path: join(SHOTS, 'forgot.png') });
  await guest.goto(/http\S+\/reset#\S+/.exec(output)[0]); await guest.fill('#password', 'a brand new password');
  if (SHOTS) await guest.screenshot({ path: join(SHOTS, 'reset.png') });
  await guest.click('text=Save password'); await guest.waitForSelector('text=Password changed.'); await guest.waitForSelector('.tabs');
  await page.goto(`${BASE}/app`); await page.waitForSelector('h1:text-is("Log in")'); // signed out elsewhere
  await page.fill('#email', 'sam@alder.test'); await page.fill('#password', 'a brand new password'); await page.click('button.main'); await page.waitForSelector('.tabs');

  // ---- extension ----
  const zip = join(tmp, 'x.zip');
  writeFileSync(zip, Buffer.from(await (await fetch(`${link}/blotward-extension.zip`)).arrayBuffer()));
  execFileSync('unzip', ['-q', zip, '-d', tmp]);
  const ext = join(tmp, 'blotward-extension');
  ctx = await chromium.launchPersistentContext(join(tmp, 'profile'), { channel: 'chromium', headless: true, viewport: { width: 900, height: 620 }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  await ctx.route(/^https:\/\/(chatgpt\.com|chat\.deepseek\.com)\//, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>AI</title><body><h1>Stand-in AI page</h1>
    <form><div id="ed" contenteditable="true" style="border:1px solid;min-height:60px;white-space:pre-wrap"></div><textarea id="ta"></textarea><input type="file" id="f"><button type="submit" aria-label="Send prompt">Send</button></form><pre id="sent"></pre>
    <script>const send=()=>{sent.textContent+=(ed.innerText||ta.value)+'|'};document.querySelector('form').onsubmit=e=>{e.preventDefault();send()};ed.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}}</script>` }));
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const popup = await ctx.newPage();
  await popup.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html`);
  assert.equal(await popup.isVisible('#code'), false, 'a company download needs no code'); await popup.fill('#name', 'Sam');
  await popup.click('button'); await popup.waitForTimeout(300); assert.equal(await popup.isVisible('text=Protection is on'), false, 'no consent, no protection');
  assert.equal(await sw.evaluate(async () => (await chrome.storage.local.get('token')).token), undefined);
  assert.equal(await popup.getAttribute('#privacy', 'href'), `${BASE}/privacy`);
  await popup.check('#agree'); await popup.click('button'); await popup.waitForSelector('text=Protection is on');

  const ai = await ctx.newPage(); await ai.goto('https://chatgpt.com/'); await ai.waitForTimeout(300);
  const paste = (sel, text) => ai.evaluate(([s, t]) => {
    const el = document.querySelector(s); el.focus(); const d = new DataTransfer(); d.setData('text/plain', t);
    if (el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))) document.execCommand('insertText', false, t);
  }, [sel, text]);
  const text = (s) => ai.evaluate((q) => { const e = document.querySelector(q); return e.value ?? e.innerText; }, s);
  const clear = () => ai.evaluate(() => { ed.textContent = ''; ta.value = ''; sent.textContent = ''; });
  // The panel is in a closed shadow root and focuses its first button, so it is driven by keyboard.
  const press = async (n) => { await ai.waitForTimeout(100); for (let i = 1; i < n; i++) await ai.keyboard.press('Tab'); await ai.keyboard.press('Enter'); await ai.waitForTimeout(100); };

  await paste('#ed', 'hello there'); assert.equal(await text('#ed'), 'hello there');
  await clear(); await paste('#ed', 'mail dana@clinic.com now'); assert.equal(await text('#ed'), 'mail [EMAIL_1] now');
  await clear(); await paste('#ed', 'card 4242 4242 4242 4242'); assert.equal(await text('#ed'), '', 'block');
  if (SHOTS) await ai.screenshot({ path: join(SHOTS, 'extension.png') });
  await press(1); assert.equal(await text('#ed'), 'card [CARD_1]');
  await clear(); await paste('#ta', 'project falcon mail a@b.com'); assert.equal(await text('#ta'), '');
  await press(2); assert.equal(await text('#ta'), 'project falcon mail [EMAIL_1]', 'paste anyway still removes the email');
  // typed text, Enter key and Send button
  await clear(); await ai.click('#ed'); await ai.keyboard.type('ssn 219-09-9999'); await ai.keyboard.press('Enter'); assert.equal(await text('#sent'), '');
  await press(1); assert.equal(await text('#ed'), 'ssn [SSN_1]');
  await ai.click('[aria-label="Send prompt"]'); assert.equal(await text('#sent'), 'ssn [SSN_1]|');
  await clear(); await ai.click('#ed'); await ai.keyboard.type('card 5555555555554444'); await ai.click('[aria-label="Send prompt"]'); assert.equal(await text('#sent'), '');

  // block a tool from the dashboard, then check the open tab and the feed
  await page.click('.tabs >> text=Activity'); await page.waitForSelector('text=was stopped from sending');
  const feed = await page.textContent('.feed'); assert.ok(!/4242|falcon|dana/i.test(feed)); assert.match(feed, /still sent protected company terms to/); console.log(feed.replace(/\s+/g, ' '));
  await page.click('fieldset:has-text("Decision for ChatGPT") >> text=Block'); await page.waitForSelector('text=Saved.');
  await popup.reload(); await ai.waitForTimeout(500);
  assert.ok(await ai.evaluate(() => document.elementFromPoint(20, 20).localName === 'blotward-ui'), 'blocked tool is covered');

  // ---- Chrome Web Store copy: no code built in ----
  const { extensionFiles } = await import('../server/extension.js');
  const storeExt = join(tmp, 'store'); mkdirSync(join(storeExt, 'icons'), { recursive: true });
  for (const [name, data] of Object.entries(extensionFiles({ appUrl: BASE }))) writeFileSync(join(storeExt, name), data);
  store = await chromium.launchPersistentContext(join(tmp, 'profile2'), { channel: 'chromium', headless: true, viewport: { width: 336, height: 430 }, args: [`--disable-extensions-except=${storeExt}`, `--load-extension=${storeExt}`] });
  const sw2 = store.serviceWorkers()[0] || await store.waitForEvent('serviceworker');
  const p2 = await store.newPage();
  await p2.goto(`chrome-extension://${new URL(sw2.url()).host}/popup.html`);
  await p2.waitForSelector('#code'); await p2.fill('#name', 'Lee'); await p2.check('#agree');
  await p2.fill('#code', 'WRONGCODE1'); await p2.click('button'); await p2.waitForSelector('text=That invite code does not work');
  if (SHOTS) await p2.screenshot({ path: join(SHOTS, 'popup.png') });
  await p2.fill('#code', ` ${link} `); await p2.click('button'); await p2.waitForSelector('text=Protection is on');
  assert.deepEqual(errors, []);
  console.log('e2e passed');
} finally { await ctx?.close(); await store?.close(); server.kill(); }
process.exit(0);
