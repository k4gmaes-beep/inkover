/*
 * Detection engine. This one file runs in the browser extension, the web app
 * and Node (tests), so what the demo shows is exactly what the extension does.
 * It is a classic script because MV3 content scripts cannot be ES modules.
 */
(() => {
  const CATEGORIES = {
    credentials: { label: 'Passwords and keys', noun: 'passwords and keys', hint: 'API keys, private keys, database URLs, passwords' },
    payment: { label: 'Payment details', noun: 'payment details', hint: 'Card numbers, IBANs, and US bank account and routing numbers' },
    identity: { label: 'Government IDs', noun: 'government IDs', hint: 'US Social Security numbers and tax IDs (ITIN, EIN), UK National Insurance numbers, Emirates IDs' },
    contact: { label: 'Contact details', noun: 'contact details', hint: 'Email addresses and phone numbers' },
    custom: { label: 'Your own terms', noun: 'protected company terms', hint: 'Client names, project codenames, anything you list' },
  };
  const ACTIONS = ['allow', 'redact', 'warn', 'block']; // least to most strict
  const DEFAULT_POLICY = {
    rules: { credentials: 'block', payment: 'block', identity: 'block', contact: 'redact', custom: 'warn' },
    keywords: [],
    files: 'allow',
  };

  function luhn(value) {
    const digits = value.replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19 || !/^[2-6]/.test(digits)) return false;
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
      let d = +digits[digits.length - 1 - i];
      if (i % 2) { d *= 2; if (d > 9) d -= 9; }
      sum += d;
    }
    return sum % 10 === 0;
  }

  const IBAN_LENGTHS = {
    AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27,
    GB: 22, GR: 27, HR: 21, HU: 28, IE: 22, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MT: 31, NL: 18,
    NO: 15, PL: 28, PT: 25, RO: 24, SE: 24, SI: 19, SK: 24,
    AE: 23, AZ: 28, BH: 22, EG: 29, GE: 22, IL: 23, JO: 30, KW: 30, KZ: 20, LB: 28, OM: 23, PK: 24, QA: 29, SA: 24, TR: 26,
  };
  /** Returns the length of a valid IBAN at the start of `s` (spaces included), or 0. */
  function ibanLength(s) {
    const want = IBAN_LENGTHS[s.slice(0, 2)];
    if (!want) return 0;
    let compact = '';
    let i = 0;
    for (; i < s.length && compact.length < want; i++) if (s[i] !== ' ') compact += s[i];
    if (compact.length < want) return 0;
    let rem = 0;
    for (const ch of compact.slice(4) + compact.slice(0, 4)) {
      const n = parseInt(ch, 36);
      rem = (rem * (n > 9 ? 100 : 10) + n) % 97;
    }
    return rem === 1 ? i : 0;
  }

  /** US bank routing numbers carry a check digit. */
  const routing = (v) => [...v].reduce((sum, d, i) => sum + d * [3, 7, 1][i % 3], 0) % 10 === 0 && +v > 0;
  // Between a label and its number: "EIN: ", "account number is ", "acct # ".
  const GAP = '(?:\\s{0,3}(?:number|num|no\\.?|is|[:#=(-])){0,4}\\s{0,3}';

  // Quantifiers are bounded or unambiguous so a huge paste cannot stall the page.
  // When a pattern has a capture group, only the group is redacted.
  const RULES = [
    { category: 'credentials', type: 'Private key', token: 'PRIVATE_KEY', re: /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]{0,8000}?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|$)/dg },
    { category: 'credentials', type: 'AWS access key', token: 'AWS_KEY', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/dg },
    { category: 'credentials', type: 'GitHub token', token: 'GITHUB_TOKEN', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{60,255})\b/dg },
    { category: 'credentials', type: 'Stripe key', token: 'STRIPE_KEY', re: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,200}\b/dg },
    { category: 'credentials', type: 'AI provider key', token: 'AI_KEY', re: /\bsk-[A-Za-z0-9_-]{20,250}/dg, check: (v) => /\d/.test(v) && /[A-Za-z]/.test(v.slice(3)) },
    { category: 'credentials', type: 'Slack token', token: 'SLACK_TOKEN', re: /\bxox[abeprs]-[A-Za-z0-9-]{10,250}/dg },
    { category: 'credentials', type: 'Google API key', token: 'GOOGLE_KEY', re: /\bAIza[0-9A-Za-z_-]{35}/dg },
    { category: 'credentials', type: 'Session token (JWT)', token: 'JWT', re: /\beyJ[A-Za-z0-9_-]{10,4000}\.eyJ[A-Za-z0-9_-]{10,4000}\.[A-Za-z0-9_-]{10,1000}/dg },
    { category: 'credentials', type: 'Database URL with password', token: 'DATABASE_URL', re: /\b[a-z][a-z0-9+]{1,20}:\/\/[^\s:@/]{0,100}:[^\s@/]{1,200}@[^\s"'<>]{1,300}/dgi },
    {
      category: 'credentials', type: 'Password or secret', token: 'SECRET',
      re: /(?:^|[^A-Za-z0-9])(?:password|passwd|pwd|secret|secret[_-]?key|api[_-]?key|access[_-]?token|auth[_-]?token)["']?\s{0,5}[:=]\s{0,5}["']?([^\s"',;()]{8,200})/dgi,
      check: (v) => /\d/.test(v) && /[A-Za-z]/.test(v) && !/^\$?\{|^process\.env|^<|^\[/.test(v),
    },
    { category: 'payment', type: 'Card number', token: 'CARD', re: /(?<![\w.-])\d(?:[ -]?\d){12,18}(?![\w-])/dg, check: luhn },
    { category: 'payment', type: 'IBAN', token: 'IBAN', re: /\b[A-Z]{2}\d{2}[A-Z0-9 ]{11,40}/dg, length: ibanLength },
    // Plain digits are only treated as bank or tax numbers when the text says so.
    { category: 'payment', type: 'Bank routing number', token: 'ROUTING', re: new RegExp(`\\b(?:routing|ABA|RTN)${GAP}(\\d{9})(?!\\d)`, 'dgi'), check: routing },
    { category: 'payment', type: 'Bank account number', token: 'BANK_ACCOUNT', re: new RegExp(`\\b(?:bank|checking|savings|deposit) (?:account|acct\\.?|a/c)${GAP}(\\d{6,17})(?!\\d)`, 'dgi') },
    { category: 'payment', type: 'Bank account number', token: 'BANK_ACCOUNT', re: new RegExp(`\\b(?:routing|ABA|RTN)${GAP}\\d{9}[^\\d]{1,20}\\b(?:account|acct\\.?|a/c)${GAP}(\\d{6,17})(?!\\d)`, 'dgi') },
    { category: 'identity', type: 'Tax ID (EIN)', token: 'EIN', re: new RegExp(`\\b(?:F?EIN|employer identification|(?:federal )?tax ID|TIN)${GAP}(\\d{2}-\\d{7}|\\d{9})(?![\\d-])`, 'dgi') },
    { category: 'identity', type: 'Tax ID (ITIN)', token: 'ITIN', re: /(?<![\w-])9\d\d-(?:5\d|6[0-5]|7\d|8[0-8]|9[0-2]|9[4-9])-\d{4}(?![\w-])/dg },
    { category: 'identity', type: 'Tax ID (ITIN)', token: 'ITIN', re: new RegExp(`\\bITIN${GAP}(9\\d{2}[- ]?\\d{2}[- ]?\\d{4})(?![\\d-])`, 'dgi') },
    { category: 'identity', type: 'Social Security number', token: 'SSN', re: new RegExp(`\\b(?:SSN|social security)${GAP}(\\d{3}[- ]?\\d{2}[- ]?\\d{4})(?![\\d-])`, 'dgi') },
    { category: 'identity', type: 'National Insurance number', token: 'NI_NUMBER', re: /\b(?!BG|GB|KN|NK|NT|TN|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z] ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/dg },
    { category: 'identity', type: 'Emirates ID', token: 'EMIRATES_ID', re: /(?<![\w-])784-(?:19|20)\d{2}-\d{7}-\d(?![\w-])/dg },
    { category: 'identity', type: 'Social Security number', token: 'SSN', re: /(?<![\w-])(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![\w-])/dg },
    { category: 'contact', type: 'Email address', token: 'EMAIL', re: /\b[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@(?:[A-Za-z0-9-]{1,63}\.){1,5}[A-Za-z]{2,24}\b/dg },
    {
      category: 'contact', type: 'Phone number', token: 'PHONE',
      re: /(?<![\w.-])(?<!\d )(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)|\d{2,4})[ .-]?\d{3,4}[ .-]\d{3,4}(?![\w-]| \d)/dg,
      check: (v) => { const n = v.replace(/\D/g, '').length; return n >= 10 && n <= 15; },
    },
  ];

  /** Names of what was found, for use mid-sentence: "card number", but still "IBAN". */
  const typeNames = (findings) => [...new Set(findings.map((f) => (/^[A-Z][a-z]/.test(f.type) && !/^(GitHub|Stripe|Slack|Google|Social|National|Emirates)/.test(f.type) ? f.type[0].toLowerCase() + f.type.slice(1) : f.type)))];

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function scan(text, policy = DEFAULT_POLICY) {
    const found = [];
    const words = (policy.keywords || []).map((w) => w.trim()).filter(Boolean);
    const rules = words.length
      ? [...RULES, {
        category: 'custom', type: 'Protected term', token: 'CONFIDENTIAL',
        re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.sort((a, b) => b.length - a.length).map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'dgiu'),
      }]
      : RULES;
    rules.forEach((rule, priority) => {
      for (const m of text.matchAll(rule.re)) {
        const [start, matchEnd] = m.indices[1] || m.indices[0];
        let end = matchEnd;
        if (rule.length) {
          const len = rule.length(text.slice(start, end));
          if (!len) continue;
          end = start + len;
        }
        const value = text.slice(start, end);
        if (rule.check && !rule.check(value)) continue;
        found.push({ start, end, value, category: rule.category, type: rule.type, token: rule.token, priority });
      }
    });
    // Overlaps: the more specific rule (earlier in RULES) wins.
    found.sort((a, b) => a.priority - b.priority || a.start - b.start);
    const kept = [];
    for (const f of found) if (!kept.some((k) => f.start < k.end && k.start < f.end)) kept.push(f);
    return kept.sort((a, b) => a.start - b.start);
  }

  /** The same value always gets the same token, so the AI's answer still makes sense. */
  function redact(text, findings) {
    const tokens = new Map();
    const counts = {};
    let out = '';
    let at = 0;
    const parts = [];
    for (const f of findings) {
      if (!tokens.has(f.value)) {
        counts[f.token] = (counts[f.token] || 0) + 1;
        tokens.set(f.value, `[${f.token}_${counts[f.token]}]`);
      }
      const token = tokens.get(f.value);
      if (f.start > at) parts.push({ text: text.slice(at, f.start) });
      parts.push({ text: token, redacted: true, finding: f });
      out += text.slice(at, f.start) + token;
      at = f.end;
    }
    if (at < text.length) parts.push({ text: text.slice(at) });
    return { text: out + text.slice(at), parts };
  }

  /**
   * What should happen to this text under this policy?
   * `approved` holds values the person already chose to send after a warning.
   */
  function decide(text, policy = DEFAULT_POLICY, approved = new Set()) {
    const findings = scan(text, policy)
      .map((f) => ({ ...f, action: policy.rules[f.category] || 'allow' }))
      .filter((f) => !(f.action === 'warn' && approved.has(f.value)));
    const action = findings.reduce((a, f) => (ACTIONS.indexOf(f.action) > ACTIONS.indexOf(a) ? f.action : a), 'allow');
    const counts = {};
    for (const f of findings) counts[f.category] = (counts[f.category] || 0) + 1;
    const { text: redacted, parts } = redact(text, findings.filter((f) => f.action !== 'allow'));
    return { action, findings, counts, redacted, parts };
  }

  globalThis.BlotwardDetect = { CATEGORIES, ACTIONS, DEFAULT_POLICY, scan, redact, decide, typeNames };
})();
