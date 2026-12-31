// npm run restore              lists backups
// npm run restore -- FILE      chooses one; it takes effect when the app restarts
import { copyFileSync, existsSync, renameSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
if (existsSync('.env')) process.loadEnvFile('.env');
const { backupDir, checkDatabase, databaseFile, listBackups } = await import('../server/backup.js');

const wanted = process.argv[2] && basename(process.argv[2]);
const backups = listBackups();
if (!wanted) {
  console.log(backups.length ? 'Backups, newest first:' : `No backups in ${backupDir()}.`);
  for (const f of backups) console.log(`  ${f}  ${Math.ceil(statSync(join(backupDir(), f)).size / 1024)} KB`);
  if (backups.length) console.log('\nChoose one with: npm run restore -- FILE');
  process.exit(0);
}
if (!backups.includes(wanted)) { console.error('No backup with that name.'); process.exit(1); }
const source = join(backupDir(), wanted);
const target = `${databaseFile()}.restore`;
const companies = checkDatabase(source);
copyFileSync(source, `${target}.part`);
renameSync(`${target}.part`, target);
console.log(`Ready: ${wanted} (${companies} companies). Now restart the app.\nAnything newer than this backup will be lost. The current database is kept beside it.\nTo change your mind before restarting, delete ${target}`);
