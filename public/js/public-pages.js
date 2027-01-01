import { ACCOUNTANT_SAMPLE, $, $$, api, date, demoView, html, money, mountDemo, onClick, onSubmit, say, TOOLS } from './lib.js';

const DEMO_POLICY = globalThis.BlotwardDetect.DEFAULT_POLICY;

export const shell = (me, main) => html`
  <header class="top"><div class="wrap">
    <a class="logo" href="/"><span>Blot</span>ward</a>
    <nav aria-label="Main">
      <a href="/pricing">Pricing</a>
      ${me ? html`<a class="btn" href="/app">Dashboard</a>` : html`<a href="/login">Log in</a><a class="btn main wide" href="/signup">Start free trial</a>`}
    </nav>
  </div></header>
  <main id="main">${main}</main>
  <footer><div class="wrap small muted">Blotward checks text in the browser. What your team writes is never sent to us. <a href="/privacy">Privacy</a> <a href="/terms">Terms</a> <a href="/accountants">For accountants</a></div></footer>`;

const FEATURES = {
  starter: ['Up to 10 people', 'All 16 AI tools watched', 'Block, ask or remove, per type of data', 'Your own protected terms', 'AI policy and evidence report', '30 days of history'],
  team: ['Up to 50 people', 'Everything in Starter', 'Slack alert when something is blocked', 'CSV export for auditors', 'One year of history'],
};

/** False on a live server that has no Stripe key yet. */
export const canPay = (config) => config.payments !== 'off' || config.testCheckout;

export function plansView(config, me, interval = 'year') {
  const { plans } = config;
  const live = me?.plan.active && me.plan.state !== 'trial';
  return html`
    <fieldset class="segment"><legend class="skip">Billing period</legend>
      ${[['month', 'Monthly'], ['year', 'Yearly']].map(([v, l]) => html`<label><input type="radio" name="interval" value="${v}" ${v === interval ? html`checked` : ''}><span>${l}</span></label>`)}
    </fieldset>
    ${me && !canPay(config) ? html`<p class="plans-note"><mark>Paid plans aren’t open yet.</mark> You can’t be charged, and your settings are kept.</p>` : ''}
    <p class="error" id="plan-error" role="alert"></p>
    <div class="plans">${Object.entries(plans).map(([key, p]) => {
      const current = live && me.plan.plan === key && me.billing.interval === interval;
      return html`<section class="plan ${key === 'starter' ? 'pick' : ''}" aria-labelledby="plan-${key}">
        <h2 id="plan-${key}">${p.name}</h2>
        <div class="price">${money(p[interval])}<small> per ${interval}</small></div>
        <p class="muted">${interval === 'year'
          ? `${money(p.month * 12 - p.year)} less than paying ${money(p.month)} a month.`
          : `Or ${money(p.year)} a year, which saves ${money(p.month * 12 - p.year)}.`}</p>
        <ul>${FEATURES[key].map((f) => html`<li>${f}</li>`)}</ul>
        ${me
          ? html`<button class="${key === 'starter' ? 'main' : ''}" data-plan="${key}" ${current || !canPay(config) ? html`disabled` : ''}>${current ? 'Your current plan' : live ? `Switch to ${p.name}, ${interval === 'year' ? 'yearly' : 'monthly'}` : `Choose ${p.name}`}</button>`
          : html`<a class="btn ${key === 'starter' ? 'main' : ''}" href="/signup">Start 7-day free trial</a>`}
      </section>`;
    })}</div>`;
}
/** Mounts the plan picker into `el`, re-rendering when the period changes. */
export function mountPlans(el, config, me, interval = me?.billing.interval || 'year') {
  el.innerHTML = plansView(config, me, interval);
  $$('input[name=interval]', el).forEach((i) => i.addEventListener('change', () => {
    mountPlans(el, config, me, i.value);
    $(`input[value=${i.value}]`, el).focus();
  }));
  $$('[data-plan]', el).forEach((b) => onClick(b, async () => {
    const live = me.plan.active && me.plan.state !== 'trial';
    const p = config.plans[b.dataset.plan];
    if (live && !config.testCheckout && !confirm(`Switch to ${p.name} at ${money(p[interval])} per ${interval}? Your saved card is charged the difference now.`)) return;
    try { location.href = (await api('POST', '/billing/checkout', { plan: b.dataset.plan, interval })).url; } catch (err) { $('#plan-error', el).textContent = err.message; }
  }));
}

const PITCH = {
  everyone: {
    title: html`Keep <mark>client data</mark> out of ChatGPT`,
    lead: 'Blotward is a browser extension for small teams. It spots passwords, card numbers and client details as someone pastes them into an AI tool, and blots them out before they get there.',
  },
  accountants: {
    title: html`Keep <mark>client tax data</mark> out of ChatGPT`,
    lead: 'Blotward is a browser extension for small accounting firms. It spots Social Security numbers, EINs and bank details as someone pastes them into an AI tool, and blots them out before they get there.',
    note: 'Client names are caught once you add them to your own list. US tax and bank numbers written without dashes are caught when a label such as “EIN” or “routing” is next to them.',
    sample: ACCOUNTANT_SAMPLE,
  },
};
export const accountants = (ctx) => landing({ ...ctx, pitch: PITCH.accountants });

export function landing({ me, config, root, pitch = PITCH.everyone }) {
  root.innerHTML = shell(me, html`
    <div class="wrap hero">
      <h1>${pitch.title}</h1>
      <p class="lead">${pitch.lead}</p>
      <div class="actions"><a class="btn main" href="${me ? '/app' : '/signup'}">${me ? 'Open your dashboard' : 'Start 7-day free trial'}</a><span class="muted">No card needed. Set up in about five minutes.</span></div>
      ${demoView()}
      <p class="small muted">Edit the text on the left. This runs in your browser and nothing you type here is sent anywhere. ${pitch.note || ''}</p>
    </div>
    <section class="band"><div class="wrap split">
      <h2>From first install to an answer for your clients</h2>
      <ol class="steps">
        <li><h3>Share one link with your team</h3><p>Each person adds the extension to Chrome or Edge and types their name. There is nothing to install on a server.</p></li>
        <li><h3>See which AI tools people really use</h3><p>${Object.keys(TOOLS).length} tools are recognised, from ChatGPT to DeepSeek. Approve the ones you trust and block the rest.</p></li>
        <li><h3>Let the extension catch mistakes</h3><p>You choose what happens for each type of data: block it, ask the person, or swap it for a placeholder so the AI can still help.</p></li>
        <li><h3>Hand over the evidence</h3><p>When a client or insurer asks how you control AI use, print a report with your policy, approved tools and what was caught.</p></li>
      </ol>
    </div></section>
    <section class="band"><div class="wrap">
      <h2>What you can see, and what you can’t</h2>
      <p>Your team will ask, so here is the full answer. The same note is in the extension.</p>
      <div class="scroll"><table>
        <thead><tr><th scope="col">Never sent to Blotward or shown to you</th><th scope="col">Shows in your dashboard</th></tr></thead>
        <tbody>
          <tr><td>Every prompt they write</td><td>Which AI tools they opened</td></tr>
          <tr><td>The password, card or name that was caught</td><td>The type of data, such as “card number”, and how many</td></tr>
          <tr><td>The AI’s answers</td><td>Whether it was blocked, removed or sent anyway</td></tr>
        </tbody>
      </table></div>
    </div></section>
    <section class="band"><div class="wrap">
      <h2>One price for the whole team</h2>
      <p>Try everything free for 7 days, then pick a plan.</p>
      <div id="plans"></div>
    </div></section>`);
  mountDemo(() => DEMO_POLICY, pitch.sample);
  mountPlans($('#plans'), config, me);
}

export function pricing({ me, config, root }) {
  root.innerHTML = shell(me, html`
    <div class="wrap app">
      <h1>One price for the whole team</h1>
      <p>${me ? 'Billing starts today when you choose a plan. Cancel whenever you like and keep access until the period ends.' : 'Try everything free for 7 days with no card. Cancel whenever you like.'}</p>
      <div id="plans"></div>
      <section class="band split">
        <h2>Before you buy</h2>
        <div>
          <h3>What happens when the trial ends?</h3><p>Protection pauses and the extension shows OFF, so nobody thinks they are covered when they are not. Your settings are kept.</p>
          <h3>What doesn’t it cover?</h3><p>Desktop and phone apps, browsers without the extension, and the contents of uploaded files. You can block file uploads altogether.</p>
          <h3>More than 50 people?</h3><p>Blotward is built for small teams, and Team stops at 50. You would be better served by an enterprise data protection product.</p>
        </div>
      </section>
    </div>`);
  mountPlans($('#plans'), config, me);
}

export function signup({ root, config, go }) {
  root.innerHTML = shell(null, html`<div class="narrow">
    <h1>Start your free trial</h1><p>Seven days, every feature, no card.</p>
    ${config.legal.effective ? '' : html`<p><mark>Early preview.</mark> Our policies are still drafts, so please test with made-up details only.</p>`}
    <form>
      <div class="field"><label for="company">Company name</label><input id="company" name="company" required maxlength="80" autocomplete="organization"></div>
      <div class="field"><label for="email">Work email</label><input id="email" name="email" type="email" required autocomplete="email"></div>
      <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" required minlength="10" autocomplete="new-password" aria-describedby="pw"><span id="pw" class="small muted">At least 10 characters.${config.email ? '' : ' Keep it safe: we can’t reset it by email yet.'}</span></div>
      <p class="error" role="alert"></p>
      ${config.legal.effective ? html`<p class="small muted">By creating an account you agree to the <a href="/terms">terms</a> and confirm you’ve read the <a href="/privacy">privacy policy</a>.</p>` : ''}
      <button class="main">Create account</button>
    </form>
    <p class="small actions">Already have an account? <a href="/login">Log in</a></p></div>`);
  onSubmit($('form'), async (f) => { await api('POST', '/signup', Object.fromEntries(f)); go('/onboarding'); });
}
export function login({ root, go }) {
  root.innerHTML = shell(null, html`<div class="narrow">
    <h1>Log in</h1>
    <form>
      <div class="field"><label for="email">Work email</label><input id="email" name="email" type="email" required autocomplete="email"></div>
      <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password"></div>
      <p class="error" role="alert"></p>
      <button class="main">Log in</button>
    </form>
    <p class="small actions"><a href="/forgot">Forgot your password?</a></p>
    <p class="small">New here? <a href="/signup">Start a free trial</a></p></div>`);
  onSubmit($('form'), async (f) => { await api('POST', '/login', Object.fromEntries(f)); go('/app'); });
}

export function forgot({ root, me, config }) {
  if (!config.email) {
    root.innerHTML = shell(me, html`<div class="narrow"><h1>Reset your password</h1>
      <p>Password resets by email aren’t available yet, because Blotward is in early preview.${config.legal.email ? html` Write to <a href="mailto:${config.legal.email}">${config.legal.email}</a> and we’ll help.` : ''}</p>
      <p class="small actions"><a href="/login">Back to log in</a></p></div>`);
    return;
  }
  root.innerHTML = shell(me, html`<div class="narrow">
    <h1>Reset your password</h1><p>Enter your work email and we’ll send you a link.</p>
    <form>
      <div class="field"><label for="email">Work email</label><input id="email" name="email" type="email" required autocomplete="email"></div>
      <p class="error" role="alert"></p>
      <button class="main">Send link</button>
    </form>
    <p class="small actions"><a href="/login">Back to log in</a></p></div>`);
  onSubmit($('form'), async (f) => {
    await api('POST', '/forgot', Object.fromEntries(f));
    $('.narrow').innerHTML = html`<h1 tabindex="-1">Check your email</h1>
      <p>If ${f.get('email')} has an account, a link is on its way. It works for one hour.</p>
      <p class="small muted">Nothing after a few minutes? Check spam, then <a href="/forgot">try again</a>.</p>`;
    $('h1').focus();
  });
}
export function reset({ root, me, go }) {
  const token = location.hash.slice(1);
  if (!token) return go('/forgot');
  root.innerHTML = shell(me, html`<div class="narrow">
    <h1>Choose a new password</h1><p>You’ll be signed out on your other devices.</p>
    <form>
      <div class="field"><label for="password">New password</label><input id="password" name="password" type="password" required minlength="10" autocomplete="new-password" aria-describedby="pw"><span id="pw" class="small muted">At least 10 characters.</span></div>
      <p class="error" role="alert"></p>
      <button class="main">Save password</button>
    </form>
    <p class="small actions"><a href="/forgot">Ask for a new link</a></p></div>`);
  onSubmit($('form'), async (f) => {
    await api('POST', '/reset', { token, password: f.get('password') });
    history.replaceState(null, '', '/reset'); // drop the used link from history
    await go('/app');
    say('Password changed.');
  });
}

/** Landing page for the emailed link. A button, because mail scanners open links on their own. */
export function verify({ root, me, go }) {
  const token = location.hash.slice(1);
  if (me && !me.needsVerifying) return go('/app');
  if (!token) return go(me ? '/confirm-email' : '/login');
  root.innerHTML = shell(me, html`<div class="narrow">
    <h1>Confirm your email</h1><p>This confirms the address is yours, so we can reach you about your account.</p>
    <form><p class="error" role="alert"></p><button class="main">Confirm email</button></form>
    <p class="small actions">Didn’t sign up? Close this page and nothing changes.</p></div>`);
  onSubmit($('form'), async () => {
    await api('POST', '/verify', { token });
    history.replaceState(null, '', '/verify');
    await go(me ? '/app' : '/login');
    say(me ? 'Email confirmed.' : 'Email confirmed. Log in to continue.');
  });
}
export function confirmEmail({ root, me, go }) {
  if (!me.needsVerifying) return go('/app');
  root.innerHTML = shell(me, html`<div class="narrow">
    <h1>Confirm your email</h1>
    <p>Open the link we sent to <strong>${me.email}</strong>. Until then you won’t get reminders before your trial ends.</p>
    <p>No email? Check spam, or correct the address and send it again.</p>
    <form>
      <div class="field"><label for="email">Work email</label><input id="email" name="email" type="email" required value="${me.email}" autocomplete="email"></div>
      <p class="error" role="alert"></p>
      <button class="main">Send again</button>
    </form>
    <p class="small actions"><a href="/app">Back to dashboard</a></p></div>`);
  onSubmit($('form'), async (f) => {
    await api('POST', '/verify/send', { email: f.get('email') });
    await go('/confirm-email');
    say(`Sent to ${f.get('email')}.`);
  });
}

/** With a store listing, people add it in one click and type the code. Until then they load the zip. */
export const installSteps = (joinCode, storeUrl) => (storeUrl
  ? html`<ol>
    <li><a href="${storeUrl}" target="_blank" rel="noopener">Add Blotward from the Chrome Web Store</a>.</li>
    <li>Click the Blotward icon in the toolbar and enter this invite code: <strong class="code">${joinCode}</strong></li>
    <li>Type your name and turn it on. Reload any AI tabs you already had open.</li>
  </ol>`
  : html`<ol>
    <li><a href="/join/${joinCode}/blotward-extension.zip" download>Download the extension</a> and unzip it somewhere permanent.</li>
    <li>Open <code>chrome://extensions</code> (or <code>edge://extensions</code>) and turn on <strong>Developer mode</strong>.</li>
    <li>Choose <strong>Load unpacked</strong> and pick the <code>blotward-extension</code> folder.</li>
    <li>Click the Blotward icon in the toolbar, type your name and turn it on. Reload any AI tabs you already had open.</li>
  </ol>`);

export async function join({ root, me, config, params }) {
  let company;
  try { ({ company } = await api('GET', `/join/${params[0]}`)); } catch (err) {
    root.innerHTML = shell(me, html`<div class="narrow"><h1>This invite didn’t work</h1><p>${err.message}</p></div>`);
    return;
  }
  root.innerHTML = shell(me, html`<div class="medium">
    <h1>${company} uses Blotward</h1>
    <p>It stops passwords and client details from being pasted into AI tools by accident. Setting it up takes a couple of minutes.</p>
    ${installSteps(params[0], config.storeUrl)}
    <h2>What your company can see</h2>
    <p>Which AI tools you open, and the type of detail that was caught, such as “card number”. Your prompts, the AI’s answers and the details themselves are checked on your computer and never sent to Blotward or your company. <a href="/privacy">Full privacy policy</a></p></div>`);
}

export function checkoutTest({ root, me, config, go }) {
  const q = new URLSearchParams(location.search);
  const [plan, interval] = [q.get('plan'), q.get('interval')];
  const p = config.plans[plan];
  if (!config.testCheckout || !p || !['month', 'year'].includes(interval)) return go('/pricing');
  root.innerHTML = shell(me, html`<div class="narrow">
    <p><mark>Test checkout. No card is charged.</mark></p>
    <h1>${p.name}, ${money(p[interval])} per ${interval}</h1>
    <p>This stands in for Stripe while <code>STRIPE_SECRET_KEY</code> is empty. Renews ${date(Date.now() + (interval === 'year' ? 365 : 30) * 864e5)}.</p>
    <div class="actions"><button class="main" id="pay">Complete test purchase</button><a href="/pricing">Go back</a></div></div>`);
  onClick($('#pay'), async () => { await api('POST', '/billing/test-activate', { plan, interval }); go('/app/billing?changed=1'); });
}
