const $ = (id) => document.getElementById(id);
async function render() {
  const { token, company, name, policy } = await chrome.storage.local.get(['token', 'company', 'name', 'policy']);
  $('join').hidden = !!token;
  $('on').hidden = !token;
  $('state').textContent = policy?.active ? 'Protection is on' : 'Protection is paused';
  $('detail').textContent = policy?.active
    ? `${name}, at ${company}.`
    : 'Nothing is being checked right now. Ask your admin to check the Inkover subscription.';
}
$('join').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('error').hidden = true;
  const res = await chrome.runtime.sendMessage({ type: 'enroll', name: $('name').value.trim() });
  if (res.error) { $('error').textContent = res.error; $('error').hidden = false; }
  render();
});
chrome.runtime.sendMessage({ type: 'sync' }).then(render);
render();
