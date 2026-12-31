/* Service worker: enrolment, policy sync and a retrying event queue. */
const REFRESH_MINUTES = 5;
let chain = Promise.resolve(); // serialises storage read-modify-write
const locked = (fn) => (chain = chain.then(fn, fn));

const config = () => fetch(chrome.runtime.getURL('config.json')).then((r) => r.json());

async function call(path, body) {
  const [{ server }, { token }] = await Promise.all([config(), chrome.storage.local.get('token')]);
  const res = await fetch(server + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Could not reach Inkover.'), { status: res.status });
  return data;
}

async function badge(policy) {
  await chrome.action.setBadgeText({ text: policy?.active ? '' : 'OFF' });
  await chrome.action.setBadgeBackgroundColor({ color: '#b3261e' });
}

async function sync() {
  const { token } = await chrome.storage.local.get('token');
  if (!token) return badge(null);
  try {
    const policy = await call('/api/ext/policy');
    await chrome.storage.local.set({ policy });
    await badge(policy);
  } catch (err) {
    // Offline: keep protecting with the last known policy. Removed by admin: sign out.
    if (err.status === 401) { await chrome.storage.local.clear(); await badge(null); }
  }
}

const flush = () => locked(async () => {
  const { queue = [], token } = await chrome.storage.local.get(['queue', 'token']);
  if (!queue.length || !token) return;
  const batch = queue.slice(0, 50);
  try {
    await call('/api/ext/events', { events: batch });
  } catch (err) {
    if (err.status !== 400) return; // retried on the next alarm
  }
  await chrome.storage.local.set({ queue: queue.slice(batch.length) });
});

const enqueue = (event) => locked(async () => {
  const { queue = [], visits = {} } = await chrome.storage.local.get(['queue', 'visits']);
  if (event.kind === 'visit') {
    const today = new Date().toISOString().slice(0, 10);
    const key = `${event.tool}:${event.action}`;
    if (visits[key] === today) return; // one visit per tool per day is enough
    visits[key] = today;
  }
  queue.push({ ...event, id: crypto.randomUUID(), at: Date.now() });
  await chrome.storage.local.set({ queue: queue.slice(-500), visits });
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type === 'event') { enqueue(msg.event).then(flush).then(() => reply({ ok: true })); return true; }
  if (msg.type === 'enroll') {
    (async () => {
      const { joinCode } = await config();
      const { token, company } = await call('/api/ext/enroll', { code: joinCode, name: msg.name });
      await chrome.storage.local.set({ token, company, name: msg.name });
      await sync();
    })().then(() => reply({ ok: true }), (err) => reply({ error: err.message }));
    return true;
  }
  if (msg.type === 'sync') { sync().then(() => reply({ ok: true })); return true; }
});

const start = () => { chrome.alarms.create('tick', { periodInMinutes: REFRESH_MINUTES }); sync(); };
chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
chrome.alarms.onAlarm.addListener(() => { sync(); flush(); });
