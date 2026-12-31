import { $, $$, ACTION_LABELS, ago, api, CATEGORIES, date, demoView, html, money, mountDemo, onClick, onSubmit, plural, say, TOOLS } from './lib.js';
import { installSteps, mountPlans, shell } from './public-pages.js';

const lower = (c) => CATEGORIES[c].noun;
const listText = (items) => new Intl.ListFormat('en').format(items);

// ---------- policy form, shared by onboarding and settings ----------
const policyFields = (policy) => html`
  <fieldset><legend><h2>When someone pastes…</h2></legend>
    ${Object.entries(CATEGORIES).map(([key, c]) => html`<div class="rule">
      <label for="rule-${key}">${c.label}<span class="hint">${c.hint}</span></label>
      <select id="rule-${key}" name="rule-${key}">${Object.entries(ACTION_LABELS).map(([v, l]) => html`<option value="${v}" ${policy.rules[key] === v ? html`selected` : ''}>${l}</option>`)}</select>
    </div>`)}
  </fieldset>
  <div class="field"><label for="keywords">Your own terms, one per line</label>
    <p class="small muted">Client names, unreleased products, project codenames. Whole words, any capitalisation.</p>
    <textarea id="keywords" name="keywords" rows="4" placeholder="Project Falcon&#10;Whitfield Clinic">${policy.keywords.join('\n')}</textarea></div>
  <div class="field"><label class="check"><input type="checkbox" name="files" ${policy.files === 'block' ? html`checked` : ''}> Block file uploads to AI tools</label></div>`;
const readPolicy = (f) => ({
  rules: Object.fromEntries(Object.keys(CATEGORIES).map((c) => [c, f.get(`rule-${c}`)])),
  keywords: f.get('keywords').split('\n').map((s) => s.trim()).filter(Boolean),
  files: f.get('files') ? 'block' : 'allow',
});

// ---------- onboarding ----------
export function onboarding({ me, root, config, go }) {
  const state = { size: '2–10', tools: ['chatgpt'], policy: structuredClone(me.policy) };
  const step = (n, title, body, focus = true) => {
    root.innerHTML = shell(me, html`<div class="medium"><p class="muted">Step ${n} of 4</p><h1 tabindex="-1">${title}</h1>${body}</div>`);
    scrollTo(0, 0);
    if (focus) $('h1').focus();
  };
  const one = (focus) => {
    step(1, `Which AI tools are fine at ${me.company}?`, html`<form>
      <p>Tick the ones your team may use. You can block others later, once you see what people open.</p>
      <fieldset><legend class="skip">Approved AI tools</legend><div class="checks">${Object.entries(TOOLS).map(([k, t]) => html`<label class="check"><input type="checkbox" name="tool" value="${k}" ${state.tools.includes(k) ? html`checked` : ''}> ${t.name}</label>`)}</div></fieldset>
      <div class="field"><label for="size">How many people are on the team?</label><select id="size" name="size">${['Just me', '2–10', '11–50', 'More than 50'].map((s) => html`<option ${s === state.size ? html`selected` : ''}>${s}</option>`)}</select></div>
      <button class="main">Continue</button></form>`, focus);
    onSubmit($('form'), (f) => { state.tools = f.getAll('tool'); state.size = f.get('size'); two(); });
  };
  const two = () => {
    step(2, 'What should stay private?', html`<form><p>These defaults suit most teams. Add your own terms if you have them.</p>${policyFields(state.policy)}
      <div class="actions"><button class="main">Continue</button><button type="button" id="back">Back</button></div></form>`);
    onSubmit($('form'), (f) => { state.policy = readPolicy(f); three(); });
    $('#back').onclick = () => one(true);
  };
  const three = () => {
    step(3, 'Try your rules', html`<p>Type or paste something your team might send. Text you enter here stays in this tab.</p>${demoView('What the AI tool gets')}
      <div class="actions"><button class="main" id="next">These rules look right</button><button id="back">Change the rules</button></div>`);
    mountDemo(() => state.policy);
    onClick($('#next'), async () => { await api('POST', '/onboarding', state); four(); });
    $('#back').onclick = two;
  };
  const four = () => {
    step(4, 'Add it to your own browser first', html`<p>Then invite everyone else from the People page.</p>
      <div class="sheet">${installSteps(me.joinCode, config.storeUrl)}</div>
      <form><p class="actions"><label class="check"><input type="checkbox" name="sample" checked> Fill my dashboard with sample activity so I can look around</label></p>
      <p class="error" role="alert"></p><button class="main">Go to my dashboard</button></form>`);
    onSubmit($('form'), async (f) => { if (f.get('sample')) await api('POST', '/onboarding', { ...state, sample: true }); go('/app'); });
  };
  one(false);
}

// ---------- app frame ----------
const TABS = [['/app', 'Activity'], ['/app/rules', 'Rules'], ['/app/people', 'People'], ['/app/report', 'Report'], ['/app/billing', 'Billing']];
function frame({ me, root, path }, title, body) {
  const trial = me.plan.state === 'trial';
  const sample = me.sample && html`<span>You’re looking at sample activity.</span><button class="link" id="clear-sample">Remove it</button>`;
  root.innerHTML = html`
    <header class="top"><div class="wrap"><a class="logo" href="/app"><span>Blot</span>ward</a><nav aria-label="Account"><span class="muted wide">${me.company}</span><button class="link" id="logout">Log out</button></nav></div></header>
    <nav class="tabs" aria-label="Dashboard"><div class="wrap">${TABS.map(([href, l]) => html`<a href="${href}" ${path === href ? html`aria-current="page"` : ''}>${l}</a>`)}</div></nav>
    ${me.needsVerifying ? html`<div class="notice plain"><div class="wrap"><span>Please confirm ${me.email}.</span><a href="/confirm-email">Didn’t get the email?</a></div></div>` : ''}
    ${trial ? html`<div class="notice"><div class="wrap"><span>${plural(me.plan.daysLeft, 'day')} left in your free trial.</span><a href="/app/billing">Choose a plan</a>${sample}</div></div>` : ''}
    ${me.plan.state === 'past_due' ? html`<div class="notice"><div class="wrap"><span>Your last payment failed. Update your card to keep protection on.</span><a href="/app/billing">Fix payment</a></div></div>` : ''}
    ${sample && !trial ? html`<div class="notice"><div class="wrap">${sample}</div></div>` : ''}
    <main id="main" class="wrap app"><h1>${title}</h1>${body}</main>`;
  onClick($('#logout'), async () => { await api('POST', '/logout', {}); location.href = '/'; });
  onClick($('#clear-sample'), async () => { await api('DELETE', '/sample', {}); location.reload(); });
}
/** Shown in place of any paid page once access has ended. */
export function paywall(ctx) {
  frame(ctx, 'Protection is paused', html`<p>Your ${ctx.me.billing.interval ? 'subscription' : 'free trial'} has ended. The extension is off for ${ctx.me.seatsUsed ? plural(ctx.me.seatsUsed, 'person', 'people') : 'your team'}, and your rules are saved. Choose a plan to turn it back on.</p>
    ${ctx.me.seatsUsed ? html`<p><a href="/app/people">Remove people</a> first if you want a smaller plan.</p>` : ''}<div id="plans"></div>`);
  mountPlans($('#plans'), ctx.config, ctx.me);
}

// ---------- activity ----------
const RESULT = {
  block: (e, what) => (e.kind === 'visit' ? 'tried to open' : e.kind === 'file' ? 'was stopped from uploading a file to' : html`was stopped from sending <strong>${what}</strong> to`),
  redact: (_e, what) => html`had <strong>${what}</strong> blotted out in`,
  override: (_e, what) => html`was warned, and still sent <strong>${what}</strong> to`,
  allow: (e, what) => (e.kind === 'file' ? 'uploaded a file to' : html`sent <strong>${what}</strong> to`),
};
const eventLine = (e) => {
  const what = listText(Object.entries(e.counts).map(([c, n]) => `${lower(c)}${n > 1 ? ` (${n})` : ''}`)) || 'text';
  return html`<li><time datetime="${new Date(e.created_at).toISOString()}">${ago(e.created_at)}</time><span>${e.person} ${RESULT[e.action](e, what)} ${TOOLS[e.tool]?.name || e.tool}</span></li>`;
};
export async function activity(ctx) {
  const { tools, events } = await api('GET', '/overview');
  const seen = tools.filter((t) => t.people || t.decision === 'blocked').sort((a, b) => b.people - a.people);
  const undecided = seen.filter((t) => t.people && t.decision === 'undecided').length;
  const week = events.filter((e) => e.created_at > Date.now() - 7 * 864e5 && ['block', 'redact'].includes(e.action)).length;
  frame(ctx, week ? `${plural(week, 'leak')} stopped in the last 7 days` : 'Nothing caught in the last 7 days', html`
    <section><h2>AI tools in use</h2>
      ${seen.length ? html`${undecided ? html`<p>${undecided === 1 ? '1 tool needs' : `${undecided} tools need`} a decision from you.</p>` : ''}
        <table class="stack"><thead><tr><th scope="col">Tool</th><th scope="col">People</th><th scope="col">Last opened</th><th scope="col">Your decision</th></tr></thead><tbody>
        ${seen.map((t) => html`<tr><th scope="row">${t.name}</th><td>${plural(t.people, 'person', 'people')}</td><td>${t.lastSeen ? ago(t.lastSeen) : 'never'}</td>
          <td><fieldset class="segment sm"><legend class="skip">Decision for ${t.name}</legend>${[['approved', 'Approve'], ['blocked', 'Block'], ['undecided', 'Undecided']].map(([v, l]) => html`<label><input type="radio" name="d-${t.key}" data-tool="${t.key}" value="${v}" ${t.decision === v ? html`checked` : ''}><span>${l}</span></label>`)}</fieldset></td></tr>`)}
        </tbody></table>`
        : html`<p>No AI tools seen yet. They appear here once someone with the extension opens one.</p><a class="btn main" href="/app/people">Invite your team</a>`}
    </section>
    <section><div class="between"><h2>What was caught</h2>${events.length ? (ctx.me.plan.csv ? html`<a href="/api/events.csv" download>Export CSV</a>` : html`<a href="/app/billing">Export CSV with Team</a>`) : ''}</div>
      ${events.length ? html`<ul class="feed">${events.map(eventLine)}</ul>${events.length === 200 ? html`<p class="small muted gap">Showing the latest 200.</p>` : ''}` : html`<p>When the extension blocks or removes something, it is listed here by type. The text itself is never recorded.</p>`}
    </section>`);
  $$('[data-tool]').forEach((r) => r.addEventListener('change', async () => {
    try { await api('PUT', `/tools/${r.dataset.tool}`, { decision: r.value }); say('Saved. Browsers pick this up within 5 minutes.'); } catch (err) { say(err.message); activity(ctx); }
  }));
}

export function rules(ctx) {
  frame(ctx, 'Rules', html`<form>${policyFields(ctx.me.policy)}<p class="error" role="alert"></p><button class="main">Save rules</button></form>
    <section class="after"><h2>Test your rules</h2><p>This uses the rules above, saved or not.</p>${demoView('What the AI tool gets')}</section>`);
  const form = $('main form');
  const refresh = mountDemo(() => readPolicy(new FormData(form)));
  form.addEventListener('input', refresh);
  onSubmit(form, async (f) => { await api('PUT', '/policy', readPolicy(f)); say('Rules saved. Browsers pick them up within 5 minutes.'); });
}

export async function people(ctx) {
  const { me } = ctx;
  const { devices } = await api('GET', '/devices');
  const link = `${location.origin}/join/${me.joinCode}`;
  const seatNote = `${plural(me.seatsUsed, 'person', 'people')}${me.plan.active ? ` of ${me.plan.seats}` : ''} connected.`;
  frame(ctx, 'People', html`
    ${me.plan.active ? html`<section><h2>Invite your team</h2><p>Send this link to everyone. It explains the extension and walks them through adding it.</p>
      <div class="copy"><input aria-label="Invite link" id="link" readonly value="${link}"><button class="main" id="copy">Copy link</button></div>
      <p class="gap">Invite code: <strong class="code">${me.joinCode}</strong></p>
      <p class="small muted">Anyone with the link or code can join. If it spreads too far, <button class="link" id="rotate">make a new link</button>.</p></section>` : html`<p>Protection is paused. <a href="/app/billing">Choose a plan</a> to turn it back on.</p>`}
    <section><h2>Connected browsers</h2><p>${seatNote}</p>
      ${devices.length ? html`<table class="stack"><thead><tr><th scope="col">Name</th><th scope="col">AI tools opened</th><th scope="col">Last active</th><th scope="col"><span class="skip">Actions</span></th></tr></thead><tbody>
        ${devices.map((d) => html`<tr><th scope="row">${d.name}</th><td>${listText(d.tools.map((t) => TOOLS[t]?.name || t)) || 'None yet'}</td><td>${ago(d.lastSeen)}</td><td><button class="link" data-remove="${d.id}" data-name="${d.name}">Remove</button></td></tr>`)}
      </tbody></table>` : ''}</section>
    ${me.plan.active ? html`<section><h2>Slack alerts</h2>${me.plan.slack ? html`<p>Get a message when something is blocked. ${me.slackConnected ? 'Alerts are on.' : ''}</p>
      <form><label for="url">Slack incoming webhook URL</label><div class="copy"><input id="url" name="url" type="url" placeholder="${me.slackConnected ? 'Leave empty and save to turn alerts off' : 'https://hooks.slack.com/services/…'}"><button>Save</button></div><p class="error" role="alert"></p></form>`
      : html`<p>Slack alerts are part of Team. <a href="/app/billing">See plans</a></p>`}</section>` : ''}`);
  onClick($('#copy'), async () => {
    try { await navigator.clipboard.writeText(link); say('Link copied.'); } catch { $('#link').select(); say('Press Ctrl+C or Cmd+C to copy.'); }
  });
  onClick($('#rotate'), async () => {
    if (!confirm('Make a new link? The old link and code stop working. People already connected stay connected.')) return;
    await api('POST', '/join-code', {}); location.reload();
  });
  $$('[data-remove]').forEach((b) => onClick(b, async () => {
    if (!confirm(`Remove ${b.dataset.name}? Their history is deleted and their browser stops being protected.`)) return;
    await api('DELETE', `/devices/${b.dataset.remove}`, {}); location.reload();
  }));
  if ($('main form')) onSubmit($('main form'), async (f) => { await api('PUT', '/slack', { url: f.get('url') }); location.reload(); });
}

export async function report(ctx) {
  const { me } = ctx;
  const { tools, events } = await api('GET', '/overview');
  const names = (d) => listText(tools.filter((t) => t.decision === d).map((t) => t.name));
  const recent = events.filter((e) => e.created_at > Date.now() - 30 * 864e5);
  const count = (a) => recent.filter((e) => e.action === a).length;
  const by = (a) => Object.keys(CATEGORIES).filter((c) => me.policy.rules[c] === a).map(lower);
  const more = events.length === 200 ? ' (latest 200 events)' : '';
  frame(ctx, 'Report', html`
    <div class="between noprint"><p>Your AI policy and the evidence behind it, ready for a client questionnaire or insurer. It fills in from your current settings.</p><button class="main" id="print">Print or save as PDF</button></div>
    <article class="report">
      <h2>${me.company}: AI use policy and controls</h2><p class="muted">${date(Date.now())}${me.sample ? html`. <mark>Includes sample activity. Remove it before sharing.</mark>` : ''}</p>
      <section><h3>Policy for staff</h3><ul>
        <li>${names('approved') ? `Approved AI tools: ${names('approved')}.` : 'No AI tools have been approved yet.'}</li>
        ${names('blocked') ? html`<li>Blocked AI tools: ${names('blocked')}.</li>` : ''}
        ${by('block').length ? html`<li>Never enter ${listText(by('block'))} into an AI tool. The company browser extension blocks this.</li>` : ''}
        ${by('redact').length ? html`<li>${listText(by('redact')).replace(/^./, (c) => c.toUpperCase())} are replaced with placeholders automatically.</li>` : ''}
        ${by('warn').length ? html`<li>Staff are asked to confirm before sending ${listText(by('warn'))}.</li>` : ''}
        ${me.policy.files === 'block' ? html`<li>File uploads to AI tools are blocked.</li>` : html`<li>Check files for client data before uploading them. File contents are not scanned.</li>`}
      </ul></section>
      <section><h3>Last 30 days${more}</h3><table><tbody>
        ${[['Connected browsers', me.seatsUsed], ['AI tools seen in use', tools.filter((t) => t.people).length], ['Blocked', count('block')], ['Details removed automatically or on request', count('redact')], ['Sent after a warning', count('override')]].map(([l, n]) => html`<tr><th scope="row">${l}</th><td>${n}</td></tr>`)}
      </tbody></table></section>
      <section><h3>Common questionnaire answers</h3><dl>
        <dt>Do you know which AI tools staff use?</dt><dd>Yes, for browsers with the Blotward extension. It records which of ${Object.keys(TOOLS).length} recognised AI websites each person opens.</dd>
        <dt>How do you prevent client data from being entered into AI tools?</dt><dd>Pasted and typed text is checked in the browser before it is sent. ${by('block').length ? `Blocked: ${listText(by('block'))}. ` : ''}${by('redact').length ? `Replaced with placeholders: ${listText(by('redact'))}. ` : ''}${by('warn').length ? `Requires confirmation: ${listText(by('warn'))}.` : ''}</dd>
        <dt>Does the control itself expose client data?</dt><dd>No. Text is checked on the person’s computer. Only the tool, the type of data, a count and the action are recorded.</dd>
        <dt>What are the known limits?</dt><dd>Pattern matching cannot find every sensitive detail. Desktop and mobile apps, browsers without the extension, and the contents of uploaded files are not covered.</dd>
      </dl></section>
    </article>`);
  onClick($('#print'), () => print());
}

export async function billingPage(ctx) {
  const q = new URLSearchParams(location.search);
  if (q.has('session_id')) {
    await api('POST', '/billing/sync', { sessionId: q.get('session_id') });
    location.replace('/app/billing?changed=1');
    return;
  }
  const { me, config } = ctx;
  const paid = me.plan.active && me.plan.state !== 'trial';
  if (q.has('changed')) { history.replaceState(null, '', '/app/billing'); if (paid) say(`You’re on ${me.plan.name}. Thank you!`); }
  frame(ctx, 'Billing', html`
    <section>${paid ? html`<p>You’re on <strong>${me.plan.name}</strong> at ${money(me.plan[me.billing.interval])} per ${me.billing.interval}. ${me.billing.periodEnd ? `${me.billing.cancelling ? 'It ends' : 'It renews'} on ${date(me.billing.periodEnd)}.` : ''}</p>`
      : me.plan.active ? html`<p>You have every feature until your trial ends in ${plural(me.plan.daysLeft, 'day')}. Billing starts the day you choose a plan.</p>` : html`<p>You don’t have an active plan, so protection is paused.</p>`}
      ${me.billing.portal ? html`<button id="portal">Card, invoices and cancellation</button>` : ''}</section>
    <div id="plans"></div>`);
  onClick($('#portal'), async () => { location.href = (await api('POST', '/billing/portal', {})).url; });
  mountPlans($('#plans'), config, me);
}
