import test from 'node:test';
import assert from 'node:assert/strict';
import '../extension/detect.js';
const { scan, decide, DEFAULT_POLICY } = globalThis.BlotwardDetect;
const types = (t, p) => scan(t, p).map((f) => f.type);
// Assembled at runtime so secret scanners do not flag this file.
const j = (...a) => a.join('');

test('finds credentials', () => {
  assert.deepEqual(types(j('key AK', 'IAIOSFODNN7EXAMPLE')), ['AWS access key']);
  assert.deepEqual(types(j('gh', 'p_', 'a1B2'.repeat(9))), ['GitHub token']);
  assert.deepEqual(types('postgres://app:hunter2@db.internal:5432/prod'), ['Database URL with password']);
  assert.deepEqual(types('DB_PASSWORD="tr0ub4dor&3xyz"'), ['Password or secret']);
  assert.deepEqual(types('-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----'), ['Private key']);
});
test('finds personal and payment data', () => {
  assert.deepEqual(types('4242 4242 4242 4242'), ['Card number']);
  assert.deepEqual(types('Pay DE89 3704 0044 0532 0130 00 TODAY PLEASE'), ['IBAN']);
  assert.deepEqual(types('SSN 219-09-9999'), ['Social Security number']);
  assert.deepEqual(types('ana@northwind.co or +1 (415) 555-0132'), ['Email address', 'Phone number']);
});
test('ignores look-alikes', () => {
  for (const t of ['4242 4242 4242 4241', 'order 1234567890123', '192.168.100.200', '2026-12-31', 'password = getPassword()',
    'password: process.env.DB_PASS1', 'https://example.com/a:b', 'DE00 3704 0044 0532 0130 00', 'the token: something', 'sk-learn-is-a-python-library-name']) {
    assert.deepEqual(types(t), [], t);
  }
});
test('custom terms match whole words, any case, and regex characters are literal', () => {
  const p = { ...DEFAULT_POLICY, keywords: ['Falcon', 'C++ (x)'] };
  assert.equal(scan('project FALCON and falconry, C++ (x)', p).length, 2);
});
test('same value keeps the same placeholder', () => {
  assert.equal(decide('a@x.com, b@x.com, a@x.com').redacted, '[EMAIL_1], [EMAIL_2], [EMAIL_1]');
});
test('strictest action wins; approved warnings pass; approved blocks do not', () => {
  assert.equal(decide('a@x.com 4242424242424242').action, 'block');
  const p = { ...DEFAULT_POLICY, keywords: ['Falcon'] };
  assert.equal(decide('Falcon', p).action, 'warn');
  assert.equal(decide('Falcon', p, new Set(['Falcon'])).action, 'allow');
  assert.equal(decide('4242424242424242', p, new Set(['4242424242424242'])).action, 'block');
});
test('large hostile input stays fast', () => {
  const t0 = performance.now();
  for (const s of ['a'.repeat(200000), '1 '.repeat(100000), 'a.'.repeat(100000), 'password='.repeat(20000), 'a://'.repeat(50000), 'eyJ'.repeat(60000), '-----BEGIN PRIVATE KEY-----'.repeat(7000)]) {
    const t = performance.now(); scan(s); const ms = performance.now() - t; assert.ok(ms < 1500, `${s.slice(0, 12)} took ${ms}`);
  }
  assert.ok(performance.now() - t0 < 5000);
});
