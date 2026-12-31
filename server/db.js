import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { applyPendingRestore } from './backup.js';

const file = process.env.DATABASE_PATH || './data/inkover.db';
if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });

if (file !== ':memory:' && process.argv[1]?.endsWith('index.js')) applyPendingRestore(file); // the app only, not scripts beside it

export const db = new DatabaseSync(file);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS orgs (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, size TEXT,
    plan TEXT, status TEXT NOT NULL DEFAULT 'trial', trial_ends_at INTEGER NOT NULL,
    billing_interval TEXT, period_end INTEGER, cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    stripe_customer_id TEXT, stripe_subscription_id TEXT,
    join_code TEXT NOT NULL UNIQUE, policy TEXT NOT NULL, slack_webhook TEXT,
    onboarded INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS orgs_sub ON orgs(stripe_subscription_id);

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL, verified_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS email_verifications (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT NOT NULL, expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS emails_sent (
    org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, kind TEXT NOT NULL, sent_at INTEGER NOT NULL,
    PRIMARY KEY (org_id, kind)
  );
  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    name TEXT NOT NULL, token_hash TEXT UNIQUE, last_seen INTEGER, created_at INTEGER NOT NULL, sample INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS devices_org ON devices(org_id);

  -- The admin's decision for a tool. No row means "needs a decision".
  CREATE TABLE IF NOT EXISTS tool_decisions (
    org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, tool TEXT NOT NULL,
    decision TEXT NOT NULL, PRIMARY KEY (org_id, tool)
  );
  CREATE TABLE IF NOT EXISTS tool_use (
    org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    tool TEXT NOT NULL, last_seen INTEGER NOT NULL, PRIMARY KEY (device_id, tool)
  );
  -- Categories and counts only. There is deliberately no column for content.
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    tool TEXT NOT NULL, kind TEXT NOT NULL, action TEXT NOT NULL, counts TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS events_org_time ON events(org_id, created_at);
`);

// Databases created before email verification existed.
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'verified_at')) {
  db.exec('ALTER TABLE users ADD COLUMN verified_at INTEGER');
}

const cache = new Map();
const prepare = (sql) => cache.get(sql) || (cache.set(sql, db.prepare(sql)), cache.get(sql));
export const get = (sql, ...args) => prepare(sql).get(...args);
export const all = (sql, ...args) => prepare(sql).all(...args);
export const run = (sql, ...args) => prepare(sql).run(...args);

/** Synchronous transaction: `fn` must not await. */
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
