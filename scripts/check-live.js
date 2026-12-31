// Checks a running site from the outside: npm run check-live -- https://app.your-domain.com
const base = (process.argv[2] || '').replace(/\/$/, '');
if (!/^(https:\/\/[^/]+|http:\/\/localhost:\d+)$/.test(base)) { console.error('Usage: npm run check-live -- https://app.your-domain.com'); process.exit(1); }
let problems = 0;
const line = (ok, good, bad) => { if (!ok) problems++; console.log(`${ok ? 'OK   ' : 'TO DO'} ${ok ? good : bad}`); };
const get = (path, headers) => fetch(base + path, { headers, redirect: 'manual', signal: AbortSignal.timeout(60_000) });
try {
  const health = await get('/healthz');
  line(health.ok, 'The app and its database are running', `The app is not healthy (status ${health.status})`);
  line(health.headers.has('strict-transport-security'), 'Secure connections are enforced', 'NODE_ENV or APP_URL is not set for production');
  const home = await get('/');
  line(home.status === 200, 'This is the main address', `This address redirects to ${home.headers.get('location')}: APP_URL is different`);
  const c = await (await get('/api/config')).json();
  line(c.payments === 'live', 'Stripe is taking real payments', c.payments === 'test' ? 'Stripe is in test mode' : 'Stripe is not set up');
  line(c.email, 'Email is set up', 'Email is not set up: no password resets or reminders');
  line(c.legal.effective, 'The privacy policy and terms are in force', 'The privacy policy and terms still say Draft');
  line(c.storeUrl, 'Invite pages link to the Chrome Web Store', 'EXTENSION_STORE_URL is not set yet');
  const ip = async (h) => (await (await get('/api/ip', h)).json()).ip;
  const mine = await ip();
  const isPrivate = !mine || /^(::ffff:)?(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|^(::1$|f[cd])/i.test(mine);
  const forged = await ip({ 'x-forwarded-for': '203.0.113.9' });
  line(!isPrivate && forged === mine, `Visitors are told apart (the site sees you as ${mine})`, `Visitor addresses look wrong (${mine}, ${forged}): check CLIENT_IP_HEADER`);
  console.log(`       Compare that address with what a "what is my IP" site shows. They should match.`);
} catch (err) { problems++; console.error(`Could not check ${base}: ${err.cause?.code || err.message}`); }
console.log(problems ? `\n${problems} to do.` : '\nEverything checks out.');
process.exitCode = problems ? 1 : 0;
