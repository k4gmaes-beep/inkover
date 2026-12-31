// Permanently deletes a company, for deletion requests.
// Look first: npm run delete-account -- someone@company.com
// Then do it: npm run delete-account -- someone@company.com --yes
import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
const { get, run } = await import('../server/db.js');
const { access } = await import('../server/plans.js');

const org = get('SELECT o.* FROM orgs o JOIN users u ON u.org_id = o.id WHERE u.email = ?', (process.argv[2] || '').toLowerCase());
if (!org) { console.error('No account with that email.'); process.exit(1); }
const count = (table) => get(`SELECT COUNT(*) AS n FROM ${table} WHERE org_id = ?`, org.id).n;
console.log(`${org.name}: ${count('users')} administrator, ${count('devices')} connected browsers, ${count('events')} records.`);
const { state } = access(org);
if (org.stripe_subscription_id && ['active', 'trialing', 'past_due'].includes(state)) {
  console.error('This company still has a paid subscription. Cancel it in Stripe first, or they will keep being charged.');
  process.exit(1);
}
if (process.argv[3] !== '--yes') { console.log('Nothing deleted. Add --yes to delete all of it for good.'); process.exit(0); }
run('DELETE FROM orgs WHERE id = ?', org.id); // everything else is removed with it
console.log('Deleted. Also delete the customer in Stripe if they asked for that.');
