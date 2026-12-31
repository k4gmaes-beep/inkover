const $ = (id) => document.getElementById(id);
const config = fetch('config.json').then((r) => r.json());

/** Accepts a bare code, one typed with spaces or dashes, or the whole invite link. */
function readCode(input) {
  const fromLink = /\/join\/([a-z0-9]+)/i.exec(input)?.[1];
  return (fromLink || input).replace(/[\s-]/g, '').toUpperCase();
}
function showCodeField() {
  $('code-field').hidden = false;
  $('code').required = true;
}

async function render() {
  const { token, company, name, policy } = await chrome.storage.local.get(['token', 'company', 'name', 'policy']);
  $('join').hidden = !!token;
  $('on').hidden = !token;
  $('state').textContent = policy?.active ? 'Protection is on' : 'Protection is paused';
  $('detail').textContent = policy?.active
    ? `${name}, at ${company}.`
    : 'Nothing is being checked right now. Ask your admin to check the Blotward subscription.';
}
$('join').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('error').hidden = true;
  if (!$('agree').checked) return; // nothing is checked or sent before consent
  const code = readCode($('code').value) || (await config).joinCode;
  const res = await chrome.runtime.sendMessage({ type: 'enroll', name: $('name').value.trim(), code });
  if (res.error) {
    $('error').textContent = res.error;
    $('error').hidden = false;
    showCodeField(); // a downloaded copy can carry a code that has since been replaced
  }
  render();
});
// The Chrome Web Store copy has no code built in; a company's own download does.
config.then(({ server }) => { $('privacy').href = `${server}/privacy`; });
config.then(({ joinCode }) => { if (!joinCode) showCodeField(); });
chrome.runtime.sendMessage({ type: 'sync' }).then(render);
render();
