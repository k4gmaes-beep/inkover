export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const render = (v) => (v == null || v === false ? '' : Array.isArray(v) ? v.map(render).join('') : v instanceof Html ? v.s : esc(v));
/** Template tag that escapes every value unless it is itself html`…`. */
export const html = (strings, ...values) => new Html(strings.reduce((out, s, i) => out + render(values[i - 1]) + s));

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers: body && { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  } catch { throw new Error('Could not reach the server. Check your connection and try again.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: res.status });
  return data;
}

let timer;
export function say(message) {
  clearTimeout(timer);
  $('#status').textContent = message;
  timer = setTimeout(() => { $('#status').textContent = ''; }, 5000);
}

/** Submits a form through `fn`, showing errors inside the form. */
export function onSubmit(form, fn) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = e.submitter || $('button', form);
    const box = $('.error', form);
    if (box) box.textContent = '';
    button.disabled = true;
    try { await fn(new FormData(form), form); } catch (err) { if (box) box.textContent = err.message; else say(err.message); } finally { button.disabled = false; }
  });
}
/** Runs an async click action, reporting failure instead of swallowing it. */
export const onClick = (el, fn) => el?.addEventListener('click', async () => {
  el.disabled = true;
  try { await fn(); } catch (err) { say(err.message); } finally { el.disabled = false; }
});

export const money = (cents) => `$${(cents / 100).toLocaleString('en-US')}`;
export const date = (ms) => new Date(ms).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
const rel = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function ago(ms) {
  const min = Math.round((ms - Date.now()) / 60000);
  if (min > -1) return 'just now';
  if (min > -60) return rel.format(min, 'minute');
  if (min > -1440) return rel.format(Math.round(min / 60), 'hour');
  return rel.format(Math.round(min / 1440), 'day');
}
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const { CATEGORIES, decide, typeNames } = globalThis.BlotwardDetect;
export const { TOOLS } = globalThis.BlotwardTools;
export const ACTION_LABELS = { allow: 'Allow and log', redact: 'Remove automatically', warn: 'Ask the person first', block: 'Block' };

export const SAMPLE = `Write a friendly reply to this customer:

"Hi, it's Dana Whitfield (dana@whitfieldclinic.com, +1 415-555-0132). You charged my card 4242 4242 4242 4242 twice for the March invoice."

Our refund script connects with
postgres://billing:Summer2026@db.internal:5432/prod
so explain why it failed.`;
export const ACCOUNTANT_SAMPLE = `Turn these notes into a polite email to the client:

Hill Street Bakery LLC, EIN 12-3456789
Owner: Dana Whitfield, SSN 219-09-9999
Direct deposit: routing 021000021, account 123456789
Reach her at dana@hillstreet.example

Ask for the missing 1099 and confirm the refund account.`;

/** Before/after panes, driven by the same engine the extension uses. */
export function demoView(label = 'What ChatGPT gets') {
  return html`<div class="demo">
    <div><label for="demo-in">What someone pastes</label><textarea id="demo-in" spellcheck="false" autocomplete="off"></textarea></div>
    <div><span class="label" id="demo-label">${label}</span><output id="demo-out" for="demo-in" aria-labelledby="demo-label"></output></div>
  </div><p class="demo-found small" id="demo-found" aria-live="polite"></p>`;
}
export function mountDemo(getPolicy, text = SAMPLE) {
  const input = $('#demo-in');
  const update = () => {
    const r = decide(input.value, getPolicy());
    $('#demo-out').innerHTML = html`${r.parts.map((p) => (p.redacted ? html`<span class="inked">${p.text.slice(1, -1).replaceAll('_', ' ')}</span>` : p.text))}`;
    const types = typeNames(r.findings);
    $('#demo-found').innerHTML = !input.value.trim() ? '' : types.length
      ? html`Found: ${types.map((t, i) => html`${i ? ' ' : ''}<mark>${t}</mark>`)}. With these rules the extension would <strong>${{ allow: 'allow it and log it', redact: 'remove the details and paste the rest', warn: 'ask the person first', block: 'stop the paste and offer a cleaned-up version' }[r.action]}</strong>.`
      : 'Nothing sensitive found, so this would paste normally.';
  };
  input.value = text;
  input.addEventListener('input', update);
  update();
  return update;
}
