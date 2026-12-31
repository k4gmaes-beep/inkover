import { chmodSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DAY = 86_400_000;
const KEEP = 7;
// The product used to be called Inkover. The live database and its backups keep that file name.
const NAME = /^inkover-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ\.db$/;

export const databaseFile = () => process.env.DATABASE_PATH || './data/inkover.db';
export const backupDir = (file = databaseFile()) => join(dirname(file), 'backups');
/** Newest first. */
export const listBackups = (dir = backupDir()) => (existsSync(dir) ? readdirSync(dir).filter((f) => NAME.test(f)).sort().reverse() : []);

/** Throws unless the file is an undamaged Blotward database. Returns how many companies it holds. */
export function checkDatabase(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const { integrity_check: result } = db.prepare('PRAGMA integrity_check').get();
    if (result !== 'ok') throw new Error(`damaged: ${result}`);
    return db.prepare('SELECT COUNT(*) AS n FROM orgs').get().n;
  } finally { db.close(); }
}

/**
 * Writes a complete, consistent copy while the app is running, then checks it.
 * A host's disk snapshot alone can catch the database halfway through a write.
 */
export function backUp(db, { force = false, now = Date.now() } = {}) {
  const dir = backupDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const newest = listBackups(dir)[0];
  if (!force && newest && now - statSync(join(dir, newest)).mtimeMs < DAY - 60_000) return null;
  const name = `inkover-${new Date(now).toISOString().slice(0, 19).replaceAll(':', '-')}Z.db`;
  const part = join(dir, `${name}.part`);
  rmSync(part, { force: true });
  db.prepare('VACUUM INTO ?').run(part);
  chmodSync(part, 0o600); // customer data: this account only
  checkDatabase(part);
  renameSync(part, join(dir, name));
  for (const old of listBackups(dir).slice(KEEP)) rmSync(join(dir, old)); // only after the new one is good
  return name;
}

/** Puts a backup chosen with `npm run restore` in place. Called before the database is opened. */
export function applyPendingRestore(file) {
  const pending = `${file}.restore`;
  if (!existsSync(pending)) return;
  checkDatabase(pending);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (const end of ['', '-wal', '-shm']) if (existsSync(file + end)) renameSync(file + end, `${file}.before-restore-${stamp}${end}`);
  renameSync(pending, file);
  console.log(`Restored the chosen backup. The previous database was kept as ${file}.before-restore-${stamp}`);
}
