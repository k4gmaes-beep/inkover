/*
 * Runs on AI sites. Text is checked here, inside the page, and is never
 * sent to Blotward. Only { tool, action, category counts } is reported.
 */
(() => {
  const { decide, typeNames } = globalThis.BlotwardDetect;
  const { TOOLS, forHost } = globalThis.BlotwardTools;
  const tool = forHost(location.hostname);
  if (!tool) return;

  let policy = null;
  const approved = new Set(); // values the person chose to send after a warning
  const reported = new Set(); // avoids logging paste + send of the same thing twice
  let inserting = false;

  const report = (kind, action, counts) =>
    chrome.runtime.sendMessage({ type: 'event', event: { tool, kind, action, counts } }).catch(() => {});

  // ---------- on-page UI (shadow DOM so site styles cannot leak in) ----------
  const host = document.createElement('blotward-ui');
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    :host{all:initial}
    .card{position:fixed;right:20px;bottom:20px;width:340px;max-width:calc(100vw - 40px);box-sizing:border-box;z-index:2147483647;
      background:#fff;color:#101413;border:2px solid #101413;border-radius:4px;padding:18px;font:15px/1.45 system-ui,sans-serif}
    .full{inset:0;width:auto;max-width:none;border:0;border-radius:0;display:grid;place-content:center;padding:32px}
    .full>*{max-width:46ch}
    strong{display:block;font-size:17px;margin:0 0 6px}
    p{margin:0 0 14px}
    .row{display:flex;gap:8px;flex-wrap:wrap}
    button{font:600 14px system-ui,sans-serif;padding:9px 13px;border:2px solid #101413;border-radius:3px;background:#fff;color:#101413;cursor:pointer}
    button.main{background:#101413;color:#fff}
    button:focus-visible{outline:3px solid #f2c200;outline-offset:2px}`;
  root.append(style);
  let timer;
  function show(title, body, buttons = [], { full = false, timeout = 0 } = {}) {
    clearTimeout(timer);
    root.querySelector('.card')?.remove();
    const card = document.createElement('div');
    card.className = full ? 'card full' : 'card';
    card.setAttribute('role', buttons.length ? 'alertdialog' : 'status');
    card.setAttribute('aria-label', title);
    const h = document.createElement('strong'); h.textContent = title;
    const p = document.createElement('p'); p.textContent = body;
    card.append(h, p);
    if (buttons.length) {
      const row = document.createElement('div'); row.className = 'row';
      buttons.forEach(([label, fn], i) => {
        const b = document.createElement('button');
        b.textContent = label;
        if (!i) b.className = 'main';
        b.onclick = () => { card.remove(); fn?.(); };
        row.append(b);
      });
      card.append(row);
    }
    root.append(card);
    if (!host.isConnected) document.documentElement.append(host);
    if (buttons.length) {
      const first = card.querySelector('button');
      first.focus();
      // Some sites (Perplexity) pull focus straight back to their own box. Ask once more.
      setTimeout(() => { if (card.isConnected && document.activeElement !== host) first.focus(); }, 60);
    }
    if (timeout) timer = setTimeout(() => card.remove(), timeout);
  }

  const describe = (findings) => typeNames(findings).join(', ');

  // ---------- editors ----------
  function editorFrom(node) {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    return el?.closest?.('textarea, [contenteditable="true"], [contenteditable="plaintext-only"]') || null;
  }
  const readEditor = (el) => (el.matches('textarea') ? el.value : el.innerText);
  const selectionSettled = () => new Promise((resolve) => {
    document.addEventListener('selectionchange', () => setTimeout(resolve), { once: true });
    setTimeout(resolve, 100); // the selection may already have been right
  });
  async function insert(el, text, { replaceAll = false } = {}) {
    el.focus();
    if (replaceAll) {
      if (el.matches('textarea')) el.select();
      else {
        // Editors such as Lexical keep their own copy of the selection and
        // update it on this event. Inserting sooner would leave the old text.
        const settled = selectionSettled();
        document.getSelection().selectAllChildren(el);
        await settled;
      }
    }
    inserting = true;
    try {
      // Rich editors handle a paste themselves, which keeps line breaks and undo right.
      const data = new DataTransfer();
      data.setData('text/plain', text);
      const unhandled = el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      if (unhandled) document.execCommand('insertText', false, text);
    } finally { inserting = false; }
  }

  function log({ findings }, action) {
    const fresh = findings.filter((f) => !reported.has(action + f.value));
    if (!fresh.length) return;
    const counts = {};
    for (const f of fresh) { reported.add(action + f.value); counts[f.category] = (counts[f.category] || 0) + 1; }
    report('text', action, counts);
  }

  const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };

  /** Text about to enter an editor by paste or drop. */
  function onIncoming(e, data) {
    if (!policy?.active || inserting) return;
    if (data?.files?.length && policy.files === 'block') {
      stop(e); return blockFile();
    }
    const text = data?.getData('text/plain');
    const el = editorFrom(e.target);
    if (!text || !el) return;
    const result = decide(text, policy, approved);
    if (result.action === 'allow') return void log(result, 'allow');
    stop(e);
    const what = describe(result.findings.filter((f) => f.action !== 'allow'));
    if (result.action === 'block') {
      log(result, 'block');
      show('Paste blocked', `This contains: ${what}. Your company policy keeps that out of ${TOOLS[tool].name}.`,
        [['Paste with it removed', () => insert(el, result.redacted)], ['Cancel']]);
    } else if (result.action === 'redact') {
      log(result, 'redact');
      insert(el, result.redacted);
      show('Pasted, with details removed', `Replaced with placeholders: ${what}.`, [], { timeout: 6000 });
    } else {
      show('Check before you paste', `This contains: ${what}.`, [
        ['Paste with it removed', () => { log(result, 'redact'); insert(el, result.redacted); }],
        ['Paste anyway', () => { approve(result); insert(el, decide(text, policy, approved).redacted); }],
        ['Cancel'],
      ]);
    }
  }
  function approve(result) {
    log({ findings: result.findings.filter((f) => f.action === 'warn') }, 'override');
    log({ findings: result.findings.filter((f) => f.action === 'redact') }, 'redact');
    result.findings.forEach((f) => f.action === 'warn' && approved.add(f.value));
  }

  /** Typed text, checked at the moment of sending. */
  function onSend(e, el) {
    if (!policy?.active || !el) return;
    const text = readEditor(el);
    const result = decide(text, policy, approved);
    if (result.action === 'allow') return void log(result, 'allow');
    stop(e);
    const what = describe(result.findings.filter((f) => f.action !== 'allow'));
    const buttons = [['Remove it', () => {
      insert(el, result.redacted, { replaceAll: true }).then(() => {
        // Never claim it worked without looking: sites change their editors.
        if (decide(readEditor(el), policy, approved).action !== 'allow') {
          return show('Please remove it yourself', `This page did not accept the change. The message still contains: ${what}.`, [['OK', () => el.focus()]]);
        }
        log(result, 'redact');
        show('Details removed', 'Check the message, then send it.', [], { timeout: 6000 });
      });
    }]];
    if (result.action === 'warn') {
      buttons.push(['Keep it', () => { approve(result); show('OK', 'Press send again.', [], { timeout: 5000 }); }]);
    } else if (result.action === 'block') log(result, 'block');
    buttons.push(['Edit myself', () => el.focus()]);
    show('Message not sent yet', `It contains: ${what}.`, buttons);
  }

  function blockFile() {
    report('file', 'block', {});
    show('File upload blocked', `Your company policy does not allow file uploads to ${TOOLS[tool].name}.`, [['OK']]);
  }

  // Window + capture: runs before the site's own handlers.
  window.addEventListener('paste', (e) => onIncoming(e, e.clipboardData), true);
  window.addEventListener('drop', (e) => onIncoming(e, e.dataTransfer), true);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) onSend(e, editorFrom(e.target));
  }, true);
  const SEND = 'button[type="submit"], button[data-testid*="send" i], button[aria-label*="send" i], button[aria-label*="submit" i]';
  window.addEventListener('click', (e) => {
    const button = e.target.closest?.(SEND);
    if (!button) return;
    const scope = button.closest('form') || document;
    const editors = [...scope.querySelectorAll('textarea, [contenteditable="true"], [contenteditable="plaintext-only"]')];
    onSend(e, editors.find((el) => readEditor(el).trim()) || null);
  }, true);
  window.addEventListener('change', (e) => {
    if (e.target.matches?.('input[type="file"]') && e.target.files.length && policy?.active) {
      if (policy.files === 'block') { stop(e); e.target.value = ''; blockFile(); } else report('file', 'allow', {});
    }
  }, true);

  // ---------- policy ----------
  function apply(next) {
    policy = next || null;
    if (!policy?.active) return;
    if (policy.tools?.[tool] === 'blocked') {
      report('visit', 'block', {});
      const block = () => show(`${TOOLS[tool].name} is not approved here`,
        'Your company has blocked this AI tool. Ask your admin which one to use instead.', [], { full: true });
      if (document.documentElement) block(); else addEventListener('DOMContentLoaded', block);
    } else root.querySelector('.full')?.remove();
  }
  chrome.storage.local.get('policy').then(({ policy: p }) => {
    apply(p);
    if (p?.active && p.tools?.[tool] !== 'blocked') report('visit', 'allow', {});
  });
  chrome.storage.onChanged.addListener((c) => c.policy && apply(c.policy.newValue));
})();
