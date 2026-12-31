// Usage: npm run reset-password -- someone@company.com
import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
const { get, run } = await import('../server/db.js');
const { hashPassword, newToken } = await import('../server/auth.js');
const user = get('SELECT id FROM users WHERE email = ?', (process.argv[2] || '').toLowerCase());
if (!user) { console.error('No account with that email.'); process.exit(1); }
const password = newToken(12);
run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(password), user.id);
run('DELETE FROM sessions WHERE user_id = ?', user.id);
console.log(`Temporary password: ${password}`);
