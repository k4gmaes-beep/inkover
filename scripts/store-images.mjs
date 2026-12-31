// Remakes the Chrome Web Store images in docs/store from the real app and extension.
// Needs Playwright (see test/e2e.mjs): node scripts/store-images.mjs
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extensionFiles } from '../server/extension.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = join(ROOT, 'docs/store');
const PORT = 3917;
const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'ink-store-'));
const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT, APP_URL: BASE, DATABASE_PATH: ':memory:' }, stdio: 'ignore' });
const font = readFileSync(join(ROOT, 'public/fonts/archivo.woff2')).toString('base64');
// A made-up chat page, so no other company's product appears in our images.
const chat = `<!doctype html><meta charset="utf-8"><style>
  *{box-sizing:border-box}body{margin:0;height:100vh;background:#f1f4f3;color:#101413;font:20px/1.5 Archivo,system-ui;display:flex;flex-direction:column;padding:56px 90px 190px}
  @font-face{font-family:Archivo;src:url(data:font/woff2;base64,${font});font-weight:100 900;font-stretch:62% 125%}
  h1{font-size:46px;line-height:1.08;font-weight:800;font-stretch:112%;margin:0 0 36px;max-width:20ch}.l{color:#4a5350;margin:0 0 10px}
  #e{flex:1;background:#fff;border:2px solid #101413;border-radius:4px;padding:22px;font-size:21px;white-space:pre-wrap;outline:0}</style>
  <h1></h1><p class="l">Example AI chat</p><div id="e" contenteditable="true"></div>`;
let ctx;
try {
  for (let i = 0; i < 50 && !(await fetch(`${BASE}/healthz`).catch(() => 0)); i++) await new Promise((r) => setTimeout(r, 100));
  const post = (path, body, cookie = '') => fetch(BASE + path, { method: 'POST', headers: { origin: BASE, cookie }, body: JSON.stringify(body) });
  const cookie = (await post('/api/signup', { email: 'sam@alder.example', company: 'Alder & Co', password: 'long enough pw' })).headers.get('set-cookie').split(';')[0];
  const me = await (await fetch(`${BASE}/api/me`, { headers: { cookie } })).json();
  const ext = join(tmp, 'ext'); mkdirSync(join(ext, 'icons'), { recursive: true });
  for (const [name, data] of Object.entries(extensionFiles({ appUrl: BASE, joinCode: me.joinCode }))) writeFileSync(join(ext, name), data);
  ctx = await chromium.launchPersistentContext(join(tmp, 'p'), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  ctx.setDefaultTimeout(8000);
  const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 340, height: 600 });
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  await popup.fill('#name', 'Maya');
  const consent = await popup.screenshot({ fullPage: true });
  await popup.check('#agree'); await popup.click('button'); await popup.waitForSelector('text=Protection is on');

  await ctx.route('https://chatgpt.com/**', (r) => r.fulfill({ contentType: 'text/html', body: chat }));
  const ai = await ctx.newPage();
  const scene = async (file, title, text) => {
    await ai.goto('https://chatgpt.com/'); await ai.waitForTimeout(400);
    await ai.evaluate((t) => { document.querySelector('h1').textContent = t; }, title);
    await ai.evaluate(async (t) => {
      await document.fonts.load('800 46px Archivo');
      const e = document.getElementById('e'); e.focus(); const d = new DataTransfer(); d.setData('text/plain', t);
      document.execCommand('insertText', false, 'Can you help with this? ');
      e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    }, text);
    await ai.waitForTimeout(500);
    await ai.screenshot({ path: join(OUT, file) });
  };
  await scene('1-blocked.png', 'Card numbers and passwords stop here', 'Refund the card 4242 4242 4242 4242 for the March invoice');
  await scene('2-removed.png', 'Contact details are swapped for placeholders', 'Write a friendly reply to dana@example.com, who called from +1 415-555-0132 about the March invoice.');

  await post('/api/onboarding', { size: '2–10', tools: ['chatgpt', 'claude'], policy: me.policy, sample: true }, cookie);
  await ctx.addCookies([{ name: 'session', value: cookie.split('=')[1], url: BASE }]);
  const web = await ctx.newPage();
  await web.addInitScript(() => addEventListener('DOMContentLoaded', () => { const s = new CSSStyleSheet(); s.insertRule('.notice.plain{display:none}'); document.adoptedStyleSheets = [s]; }));
  await web.goto(`${BASE}/app`); await web.waitForSelector('.feed'); await web.waitForTimeout(300);
  await web.screenshot({ path: join(OUT, '3-dashboard.png') });
  await web.goto(`${BASE}/app/rules`); await web.waitForSelector('.rule'); await web.waitForTimeout(300);
  await web.screenshot({ path: join(OUT, '4-rules.png') });

  const frame = async (file, width, height, body) => {
    await web.setViewportSize({ width, height });
    await web.route(`${BASE}/frame`, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><style>html,body{height:100%;overflow:hidden}</style>${body}` }));
    await web.goto(`${BASE}/frame`); await web.evaluate(() => document.fonts.load('800 60px Archivo')); await web.waitForTimeout(200);
    await web.screenshot({ path: join(OUT, file) }); await web.unroute(`${BASE}/frame`);
  };
  await frame('5-consent.png', 1280, 800, `<div style="display:grid;grid-template-columns:1fr 400px;gap:70px;align-items:center;height:100%;padding:0 90px"><div><h1 style="font-size:54px;font-weight:800">Everyone sees what is recorded before they agree</h1><p style="font-size:21px">What people write is checked on their computer and never sent to Blotward.</p></div><img alt="" style="border:2px solid #101413;border-radius:4px;max-height:720px;justify-self:center" src="data:image/png;base64,${consent.toString('base64')}"></div>`);
  await frame('promo-440x280.png', 440, 280, '<div style="background:#ffd93b;height:100%;display:grid;place-content:center"><div style="font-size:66px;font-weight:850;font-stretch:118%;line-height:1"><span style="background:#101413;color:#ffd93b;padding:.04em .2em .1em">Blot</span>ward</div></div>');
  console.log(`Wrote images to ${OUT}`);
} finally { await ctx?.close(); server.kill(); }
process.exit(0);
