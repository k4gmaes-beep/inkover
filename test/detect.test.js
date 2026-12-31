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
test('finds what accountants handle', () => {
  const cases = {
    'EIN 12-3456789': 'Tax ID (EIN)', 'Their EIN is 123456789.': 'Tax ID (EIN)', 'Federal Tax ID: 12-3456789': 'Tax ID (EIN)',
    'Employer Identification Number (12-3456789)': 'Tax ID (EIN)', 'ITIN: 912-70-1234': 'Tax ID (ITIN)', 'spouse 912-70-1234': 'Tax ID (ITIN)', 'ITIN 912701234': 'Tax ID (ITIN)',
    'SSN: 219099999': 'Social Security number', 'Social Security Number 219 09 9999': 'Social Security number',
    'routing number 021000021': 'Bank routing number', 'Checking account #: 000123456789': 'Bank account number',
    'NI number AB 12 34 56 C': 'National Insurance number', 'ID 784-1990-1234567-1': 'Emirates ID',
    'IBAN AE07 0331 2345 6789 0123 456': 'IBAN', 'SA03 8000 0000 6080 1016 7519': 'IBAN',
  };
  for (const [text, type] of Object.entries(cases)) assert.deepEqual(types(text), [type], text);
  assert.deepEqual(types('Direct deposit: routing 021000021, account 123456789'), ['Bank routing number', 'Bank account number']);
  assert.equal(decide('EIN 12-3456789').redacted, 'EIN [EIN_1]');
});
test('ignores everyday numbers in accounting text', () => {
  for (const t of ['Invoice 12-3456789', 'Revenue was 123456789 in 2026', 'routing number 021000022', 'Form 1099-NEC for 2026', 'account 4000 Sales 125000',
    'Protein 123456789', 'Net income 219099999', 'tax identification rules for 2026', 'Section 179 deduction 1160000', 'GL account 610000 Payroll']) {
    assert.deepEqual(types(t), [], t);
  }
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
  for (const s of ['a'.repeat(200000), '1 '.repeat(100000), 'a.'.repeat(100000), 'password='.repeat(20000), 'a://'.repeat(50000), 'eyJ'.repeat(60000), 'routing number '.repeat(13000), 'EIN: '.repeat(40000), 'routing 021000021 '.repeat(11000), '-----BEGIN PRIVATE KEY-----'.repeat(7000)]) {
    const t = performance.now(); scan(s); const ms = performance.now() - t; assert.ok(ms < 1500, `${s.slice(0, 12)} took ${ms}`);
  }
  assert.ok(performance.now() - t0 < 5000);
});
