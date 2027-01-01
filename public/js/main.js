import { $, api, html } from './lib.js';
import * as pub from './public-pages.js';
import * as app from './app-pages.js';
import * as legal from './legal.js';

const ROUTES = [
  [/^\/$/, pub.landing, 'Blotward: keep client data out of AI tools'],
  [/^\/accountants$/, pub.accountants, 'For accountants'],
  [/^\/pricing$/, pub.pricing, 'Pricing'],
  [/^\/signup$/, pub.signup, 'Start your free trial'],
  [/^\/login$/, pub.login, 'Log in'],
  [/^\/forgot$/, pub.forgot, 'Reset your password'],
  [/^\/reset$/, pub.reset, 'Choose a new password'],
  [/^\/privacy$/, legal.privacy, 'Privacy policy'],
  [/^\/terms$/, legal.terms, 'Terms of service'],
  [/^\/verify$/, pub.verify, 'Confirm your email'],
  [/^\/confirm-email$/, pub.confirmEmail, 'Confirm your email', 'account'],
  [/^\/join\/([A-Z0-9]+)$/, pub.join, 'Set up Blotward'],
  [/^\/checkout-test$/, pub.checkoutTest, 'Test checkout', 'account'],
  [/^\/onboarding$/, app.onboarding, 'Set up', 'account'],
  [/^\/app$/, app.activity, 'Activity', 'paid'],
  [/^\/app\/rules$/, app.rules, 'Rules', 'paid'],
  [/^\/app\/people$/, app.people, 'People', 'account'],
  [/^\/app\/report$/, app.report, 'Report', 'paid'],
  [/^\/app\/billing$/, app.billingPage, 'Billing', 'account'],
];
const root = $('#root');
let config;
let turn = 0;

function go(url) { history.pushState(null, '', url); return show(); }

async function show() {
  const mine = ++turn;
  const path = location.pathname.replace(/(.)\/$/, '$1');
  const match = ROUTES.find(([re]) => re.test(path));
  try {
    config ||= await api('GET', '/config');
    const me = await api('GET', '/me').catch((err) => { if (err.status === 401) return null; throw err; });
    if (mine !== turn) return; // the person has already moved on
    if (!match) { root.innerHTML = pub.shell(me, html`<div class="narrow"><h1>Page not found</h1><p><a href="/">Go to the home page</a></p></div>`); return; }
    const [re, view, title, guard] = match;
    if (guard && !me) return go('/login');
    if (me && ['/login', '/signup'].includes(path)) return go('/app');
    if (guard === 'paid' && me.plan.active && !me.onboarded) return go('/onboarding');
    document.title = title.startsWith('Blotward') ? title : `${title} · Blotward`;
    const ctx = { root, me, config, path, go, params: re.exec(path).slice(1) };
    await (guard === 'paid' && !me.plan.active ? app.paywall : view)(ctx);
    scrollTo(0, 0);
  } catch (err) {
    root.innerHTML = html`<main class="narrow"><h1>That didn’t load</h1><p>${err.message}</p><p><a href="${location.pathname}" data-reload>Try again</a></p></main>`;
  }
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/"]');
  if (!a || a.hasAttribute('download') || a.hasAttribute('data-reload') || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  e.preventDefault();
  go(a.getAttribute('href'));
});
addEventListener('popstate', show);
show();
