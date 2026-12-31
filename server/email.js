/**
 * Sends email through Resend's HTTP API. Without EMAIL_API_KEY, development
 * prints each message to the terminal instead.
 */
const KEY = process.env.EMAIL_API_KEY;
const FROM = process.env.EMAIL_FROM;
const API = process.env.EMAIL_API_BASE || 'https://api.resend.com';
const APP_URL = (process.env.APP_URL || '').replace(/\/$/, '');
const production = process.env.NODE_ENV === 'production';

if (KEY && !FROM) throw new Error('Set EMAIL_FROM, for example "Blotward <hello@your-domain>".');
if (!KEY && production) console.warn('EMAIL_API_KEY is not set: password resets and trial reminders will not be sent.');

export const emailReady = !!KEY || !production;

const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

async function send(to, { subject, lines, button, link, after = [] }) {
  const text = [...lines, `${button}: ${link}`, ...after].join('\n\n');
  if (!KEY) {
    if (production) throw new Error('EMAIL_API_KEY is not set.');
    console.log(`\n--- Email to ${to} (not sent) ---\nSubject: ${subject}\n\n${text}\n---\n`);
    return;
  }
  const p = (s) => `<p style="margin:0 0 16px">${esc(s)}</p>`;
  const html = `<div style="font:16px/1.5 Arial,sans-serif;color:#101413;max-width:520px">${lines.map(p).join('')}`
    + `<p style="margin:24px 0"><a href="${esc(link)}" style="background:#101413;color:#fff;padding:12px 18px;text-decoration:none;font-weight:bold;display:inline-block">${esc(button)}</a></p>`
    + `${after.map(p).join('')}</div>`;
  const res = await fetch(`${API}/emails`, {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], subject, text, html }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Email provider returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

// Anyone can type any address at signup, so nothing else they typed (such as a
// company name) is repeated in these messages. That keeps them useless for spam.
export const sendVerify = (to, token) => send(to, {
  subject: 'Confirm your email for Blotward',
  lines: ['Confirm this address so we can reach you about your Blotward account. The link works for 3 days.'],
  button: 'Confirm email',
  link: `${APP_URL}/verify#${token}`,
  after: ['If you didn’t sign up for Blotward, ignore this email and you won’t get trial emails from us.'],
});
export const sendReset = (to, token) => send(to, {
  subject: 'Reset your Blotward password',
  lines: ['Use this link to choose a new password. It works once, for the next hour.'],
  button: 'Choose a new password',
  link: `${APP_URL}/reset#${token}`, // after the #, so it never reaches server logs
  after: ['If you didn’t ask for this, ignore this email. Your password hasn’t changed.'],
});

const activity = ({ people, caught }) => {
  const connected = `${people} ${people === 1 ? 'person has' : 'people have'} the extension`;
  if (!people) return 'Nobody on your team has added the extension yet. It takes a couple of minutes, from the People page.';
  return caught ? `So far, ${connected}, and Blotward has stopped ${caught} ${caught === 1 ? 'leak' : 'leaks'}.` : `So far, ${connected}.`;
};
export const sendTrialEnding = (to, { daysLeft, ...stats }) => send(to, {
  subject: daysLeft === 1 ? 'Your Blotward trial ends within a day' : `Your Blotward trial ends in ${daysLeft} days`,
  lines: [activity(stats), 'When the trial ends, protection pauses and the extension shows OFF. To keep it on, choose a plan: from $30 a month, or $160 a year.'],
  button: 'Choose a plan',
  link: `${APP_URL}/app/billing`,
  after: ['If you do nothing, you won’t be charged.'],
});
export const sendTrialEnded = (to, stats) => send(to, {
  subject: 'Your Blotward trial has ended',
  lines: ['Protection is paused, so nothing is being checked in your team’s AI tools right now.', stats.people ? activity(stats) : 'Your rules are saved.', 'Choose a plan to turn protection back on. Everything stays as you left it.'],
  button: 'Choose a plan',
  link: `${APP_URL}/app/billing`,
  after: ['You haven’t been charged. This is the last trial email we’ll send.'],
});
