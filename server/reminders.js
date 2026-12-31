import { all, get, run } from './db.js';
import { sendTrialEnded, sendTrialEnding } from './email.js';

const DAY = 86_400_000;

function stats(orgId) {
  return {
    people: get('SELECT COUNT(*) AS n FROM devices WHERE org_id = ? AND sample = 0', orgId).n,
    caught: get(
      `SELECT COUNT(*) AS n FROM events e JOIN devices d ON d.id = e.device_id
       WHERE e.org_id = ? AND d.sample = 0 AND e.action IN ('block', 'redact')`, orgId,
    ).n,
  };
}

/** Sends each trial email once per company. Safe to run as often as you like. */
export async function sendReminders(now = Date.now()) {
  const due = (kind, from, to) => all(
    `SELECT o.id, o.trial_ends_at, u.email FROM orgs o JOIN users u ON u.org_id = o.id
     WHERE o.status = 'trial' AND u.verified_at IS NOT NULL AND o.trial_ends_at > ? AND o.trial_ends_at <= ?
       AND NOT EXISTS (SELECT 1 FROM emails_sent s WHERE s.org_id = o.id AND s.kind = ?)`, from, to, kind,
  ).map((o) => ({ ...o, kind }));
  const queue = [
    ...due('trial_ending', now, now + 2 * DAY),
    ...due('trial_ended', now - 3 * DAY, now), // older trials are left alone, e.g. after an outage
  ];
  for (const o of queue) {
    // Claimed first, so overlapping runs cannot send it twice.
    if (!run('INSERT OR IGNORE INTO emails_sent VALUES (?, ?, ?)', o.id, o.kind, now).changes) continue;
    try {
      if (o.kind === 'trial_ending') await sendTrialEnding(o.email, { daysLeft: Math.ceil((o.trial_ends_at - now) / DAY), ...stats(o.id) });
      else await sendTrialEnded(o.email, stats(o.id));
    } catch (err) {
      console.error('trial email failed, will retry', err.message);
      run('DELETE FROM emails_sent WHERE org_id = ? AND kind = ?', o.id, o.kind);
    }
  }
}
