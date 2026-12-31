# Chrome Web Store listing

Copy each block into the field named above it. Replace `YOUR-DOMAIN` first. Checked against Google's developer docs on 31 December 2026; field names can change.

## Before you submit

- [ ] The app is live at an `https://` address, on a server with an encrypted disk. Google requires user data to be encrypted in transit and at rest.
- [ ] A lawyer has reviewed the privacy policy, and it no longer says "Draft".
- [ ] You have checked that the name "Blotward" is free to use.
- [ ] You have tried the extension yourself on ChatGPT and any other site you plan to mention.
- [ ] `APP_URL=https://YOUR-DOMAIN npm run build:store` has made `dist/blotward-store.zip`. Raise `version` in `package.json` before every later upload.

## Store listing tab

**Name** and **summary** come from the extension itself: "Blotward" and "Keeps customer data and passwords out of AI tools. Checks happen on your computer."

**Description**

```
Blotward helps small teams keep passwords, card numbers and client details out of AI chat tools.

It works on 16 AI sites, including ChatGPT, Claude and Gemini. When someone pastes or types something sensitive, Blotward catches it before it is sent. Depending on your company's rules it will block it, ask first, or replace it with a placeholder such as [EMAIL_1] so the AI can still help.

WHAT IT LOOKS FOR
• Passwords, API keys and database logins
• Card numbers, IBANs, and US bank account and routing numbers
• US Social Security numbers and tax IDs, UK National Insurance numbers, Emirates IDs
• Email addresses and phone numbers
• Your own terms, such as client names and project codenames

YOU NEED A COMPANY ACCOUNT
Blotward is a paid service for teams, with a 7-day free trial and no card needed. An administrator signs up at YOUR-DOMAIN and shares an invite code. The extension does nothing until you enter that code and agree.

WHAT IT READS, AND WHAT YOUR COMPANY SEES
On supported AI sites, the extension reads what you paste, type and send. This happens on your computer. That text is never sent to Blotward.

Your company's administrator sees your name, which supported AI sites you open and when, the type of detail caught and how many, whether it was blocked, removed or sent anyway, and that a file was chosen for upload. They never see what you wrote.

It does not run on any other website and does not read your browsing history.

GOOD TO KNOW
Blotward lowers the risk of a leak but cannot catch everything. It does not cover desktop or phone apps, or the contents of uploaded files.

Blotward is independent and is not affiliated with or endorsed by the makers of the AI tools it works with.
```

| Field | Value |
| --- | --- |
| Category | Privacy & Security, or the closest one offered |
| Language | English |
| Store icon | `extension/icons/128.png` |
| Screenshots | `1-blocked.png` to `5-consent.png`, in that order |
| Small promo tile | `promo-440x280.png` |
| Homepage URL | `https://YOUR-DOMAIN` |
| Support URL | A help page or contact address you check |
| Mature content | No |

## Privacy practices tab

**Single purpose**

```
Stop sensitive information from being sent to AI chat websites by mistake, following rules set by the user's company, and show the company which supported AI sites are used and what types of information were caught.
```

**Permission justifications**

`storage`

```
Keeps the user's name, connection key, their company's rules and any unsent records in the browser, so protection works on every page load and while offline.
```

`alarms`

```
Every 5 minutes, fetches the company's latest rules and retries any records that could not be sent.
```

Host permission (your server, and the content scripts on AI sites)

```
YOUR-DOMAIN is our own server: the extension fetches the company's rules from it and sends records of what type of information was caught.

The content scripts run only on 16 named AI chat sites. They must read text as it is pasted, typed or sent on those sites, because that is the only moment a card number or password can be stopped. Text is checked locally and never transmitted. The extension does not run on any other site.
```

**Remote code:** No, I am not using remote code.

**Data usage.** Google counts data as handled even when it never leaves the computer, so tick what is read locally as well. The label shown to users will look longer than a competitor's that under-reports; the description above explains why.

| Tick | Why |
| --- | --- |
| Personally identifiable information | The user's name is sent to us. Emails, phone numbers and ID numbers are recognised locally. |
| Financial and payment information | Card, IBAN and US bank numbers are recognised locally. |
| Authentication information | Passwords and keys are recognised locally. |
| Personal communications | Messages to AI tools are read locally. |
| Web history | Which supported AI sites are opened, and when, is sent to us. |
| User activity | The Enter key, Send button, paste, drop and file selection are watched locally on supported sites. |
| Website content | Text in the message box is read locally. |

Leave unticked: health information, location.

**Certifications.** All three are true of the current code: data is not sold or passed to third parties outside approved uses, not used for anything unrelated to the single purpose, and not used to judge creditworthiness or for lending.

**Privacy policy URL:** `https://YOUR-DOMAIN/privacy`

## Test instructions tab

Google calls this optional, but the extension does nothing without a code, so a reviewer who isn't given one may reject it. Make a separate company account for them. Reviews can outlast the 7-day trial, so upgrade that account using a 100%-off promotion code created in Stripe.

```
The extension needs a company invite code.
1. Click the Blotward icon. Enter invite code: [REVIEW CODE]. Enter any name, tick "I agree to this", then choose Turn on.
2. Open https://gemini.google.com and paste: card 4242 4242 4242 4242
   A "Paste blocked" panel appears and the number does not reach the message box. This is a standard test number.
3. Paste: mail dana@example.com
   The address is replaced with [EMAIL_1].
To see what an administrator sees, log in at https://YOUR-DOMAIN/login
Email: [REVIEW EMAIL]  Password: [REVIEW PASSWORD]
```

Keep the real code and password out of this repository. It is public.

## After approval

Set `EXTENSION_STORE_URL` on your server to the listing's address. Invite pages then link to the store and show the code. If you later change what the extension collects, update the consent text in `extension/popup.html`, the privacy policy and this form together.
