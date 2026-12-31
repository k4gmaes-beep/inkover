// Builds the Chrome Web Store upload. Usage: APP_URL=https://your-domain npm run build:store
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { extensionFiles, zip } from '../server/extension.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
if (!appUrl.startsWith('https://')) {
  console.error('Set APP_URL to your live https:// address. It is built into the extension.');
  process.exit(1);
}
mkdirSync('dist', { recursive: true });
writeFileSync('dist/blotward-store.zip', zip(extensionFiles({ appUrl })));
console.log(`Wrote dist/blotward-store.zip for ${appUrl}`);
