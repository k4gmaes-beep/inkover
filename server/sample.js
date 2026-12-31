import { randomUUID } from 'node:crypto';
import { get, run, tx } from './db.js';

export const hasSample = (orgId) => !!get('SELECT 1 AS x FROM devices WHERE org_id = ? AND sample = 1 LIMIT 1', orgId);

/** Everything hangs off sample devices, so deleting them removes all of it. */
export const clearSample = (orgId) => run('DELETE FROM devices WHERE org_id = ? AND sample = 1', orgId);

export function loadSample(orgId) {
  const HOUR = 3_600_000;
  const now = Date.now();
  tx(() => {
    clearSample(orgId);
    const people = ['Maya (sample)', 'Jonas (sample)', 'Priya (sample)', 'Tom (sample)'].map((name, i) => {
      const id = randomUUID();
      run('INSERT INTO devices VALUES (?, ?, ?, NULL, ?, ?, 1)', id, orgId, name, now - i * 5 * HOUR, now - 6 * 24 * HOUR);
      return id;
    });
    const used = [[0, 'chatgpt'], [0, 'claude'], [1, 'chatgpt'], [1, 'deepseek'], [2, 'chatgpt'], [2, 'perplexity'], [3, 'claude'], [3, 'quillbot']];
    used.forEach(([p, tool], i) => run('INSERT INTO tool_use VALUES (?, ?, ?, ?)', orgId, people[p], tool, now - (i + 1) * 3 * HOUR));
    [
      [1, 0, 'chatgpt', 'text', 'block', { credentials: 1 }],
      [4, 2, 'chatgpt', 'text', 'redact', { contact: 14 }],
      [9, 1, 'deepseek', 'text', 'block', { payment: 2, contact: 1 }],
      [22, 3, 'claude', 'text', 'override', { custom: 1 }],
      [28, 2, 'perplexity', 'text', 'redact', { contact: 2 }],
      [47, 1, 'chatgpt', 'text', 'block', { credentials: 2 }],
      [70, 0, 'claude', 'text', 'redact', { contact: 3, custom: 1 }],
      [98, 3, 'quillbot', 'file', 'allow', {}],
    ].forEach(([h, p, tool, kind, action, counts]) => run('INSERT INTO events VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      randomUUID(), orgId, people[p], tool, kind, action, JSON.stringify(counts), now - h * HOUR));
  });
}
