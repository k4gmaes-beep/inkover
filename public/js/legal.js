import { html, money, plural } from './lib.js';
import { shell } from './public-pages.js';

// Every statement here describes what the code does. If you change what is
// stored, sent or kept, change this page too.

const blank = (value, name) => value || html`<mark>[${name}]</mark>`;
const contact = (l) => (l.email ? html`<a href="mailto:${l.email}">${l.email}</a>` : blank(null, 'contact email'));

const page = ({ root, me, config }, title, body) => {
  const l = config.legal;
  root.innerHTML = shell(me, html`<article class="medium legal">
    ${l.effective ? '' : html`<p><mark>Draft. Not in force, and not yet reviewed by a lawyer.</mark></p>`}
    <h1>${title}</h1>
    <p class="muted">${l.effective ? `In force from ${l.effective}.` : 'No start date set.'}</p>
    ${body}</article>`);
};

export function privacy(ctx) {
  const l = ctx.config.legal;
  const name = blank(l.name, 'legal business name');
  page(ctx, 'Privacy policy', html`
    <p>Blotward is run by ${name}, ${blank(l.address, 'business address')}. Questions and requests go to ${contact(l)}.</p>

    <h2>The short version</h2>
    <ul>
      <li>The Blotward extension checks text inside the browser. Prompts, pasted text, AI answers and the details it catches are never sent to us.</li>
      <li>We receive which supported AI tool was opened, the type of detail caught, how many, and what happened.</li>
      <li>We don’t sell data, show ads or use tracking cookies.</li>
    </ul>

    <h2>Who is responsible</h2>
    <p>If your employer or client asked you to install Blotward, they decide how it is used and can see the information in “From the extension” below. We handle it for them, so please ask them first about access or deletion. For administrators’ account and billing details, we are responsible.</p>

    <h2>What we collect</h2>
    <h3>From administrators</h3>
    <ul>
      <li>Company name, team size, work email and a scrambled (hashed) password.</li>
      <li>Your rules, including any protected terms you list. These terms are stored on our server and copied to each connected browser, because that is where checking happens. Don’t list anything your team shouldn’t see.</li>
      <li>Your plan, billing dates and Stripe reference numbers. Stripe collects card details. We never receive full card numbers.</li>
      <li>A Slack webhook address, if you turn on alerts.</li>
    </ul>
    <h3>From the extension</h3>
    <ul>
      <li>The name the person types when they turn it on.</li>
      <li>Which supported AI tools they open, and when each was last used.</li>
      <li>When something is caught: the tool, the type of detail (such as “payment details”), a count, the time, and whether it was allowed, removed, blocked or sent after a warning.</li>
      <li>That a file was chosen for upload to a supported AI tool, or that an upload was blocked. Not the file or its name.</li>
      <li>When the browser last connected to Blotward.</li>
    </ul>
    <p>To do this, the extension reads what is pasted, typed and sent on those sites, looking for passwords and keys, payment details, government IDs, contact details and your protected terms. That reading happens only on the person’s computer. Each person sees this explained and agrees to it before the extension starts.</p>
    <p>The extension runs only on the AI sites it supports. It doesn’t read other pages or browsing history. It keeps the person’s name, a connection key, the company’s rules and any unsent records in the browser’s own storage.</p>
    <h3>From every visitor</h3>
    <p>Internet addresses are held in memory for up to an hour to stop abuse, and are not saved to our database. Our hosting provider may keep its own connection logs.</p>

    <h2>How we use it</h2>
    <p>To provide the service, show administrators their dashboard, take payment, send account emails, prevent abuse and give support. We don’t use it for advertising, for credit decisions or to train AI.</p>
    <p>Where the law asks for a legal basis, ours are: performing our contract with you, our legitimate interest in keeping the service secure, and meeting legal duties.</p>
    <p>The use of information received from Google APIs will adhere to the <a href="https://developer.chrome.com/docs/webstore/program-policies/user-data-faq" rel="noopener">Chrome Web Store User Data Policy</a>, including the Limited Use requirements.</p>

    <h2>Who receives it</h2>
    <ul>
      <li><strong>The company that runs the account:</strong> its administrators see everything listed under “From the extension”.</li>
      <li><strong>Stripe:</strong> payments.</li>
      <li><strong>Resend:</strong> account emails. Trial emails include how many people are connected and how many details were caught.</li>
      <li><strong>Our hosting provider:</strong> ${blank(l.host, 'hosting provider and country')}.</li>
      <li><strong>Slack:</strong> only if an administrator turns on alerts. Each alert includes the person’s name, the tool and the type of detail.</li>
      <li><strong>Authorities:</strong> only where the law requires it.</li>
    </ul>
    <p>Some of these companies may handle data outside your country.</p>

    <h2>How long we keep it</h2>
    <ul>
      <li>Records of what was caught are deleted after about a year. Dashboards may show a shorter period, depending on the plan.</li>
      <li>When an administrator removes a person, that person’s name and records are deleted from our database.</li>
      <li>Account details are kept until the account is deleted. Ask at ${contact(l)} and we’ll delete it within 30 days, except records the law makes us keep, such as invoices.</li>
      <li>Copies in backups are removed as those backups expire.</li>
    </ul>

    <h2>Cookies</h2>
    <p>We use one cookie, which keeps administrators logged in for up to 30 days. There are no advertising or analytics cookies. Stripe’s payment pages have their own cookies.</p>

    <h2>Security</h2>
    <p>Passwords and access keys are stored in hashed form, and each company’s data is separated from every other’s. No system is perfectly secure. If a breach affects your data, we’ll tell you as the law requires.</p>

    <h2>Your rights</h2>
    <p>Depending on where you live, you may be able to see, correct, delete, move or object to the use of your data, and to complain to your data protection authority. Write to ${contact(l)}.</p>

    <h2>Children</h2>
    <p>Blotward is for workplaces and isn’t meant for anyone under 16.</p>

    <h2>Changes</h2>
    <p>If we make an important change, we’ll email administrators before it takes effect.</p>`);
}

export function terms(ctx) {
  const l = ctx.config.legal;
  const { plans, trialDays } = ctx.config;
  page(ctx, 'Terms of service', html`
    <p>These terms are between ${blank(l.name, 'legal business name')} (“we”) and the business that opens a Blotward account (“you”). By opening an account, you confirm that you can agree to them for that business.</p>

    <h2>What Blotward does</h2>
    <p>Blotward is a browser extension and dashboard that help your team avoid sending sensitive details to supported AI websites. You choose the rules.</p>

    <h2>What it can’t promise</h2>
    <p><strong>Blotward lowers the risk of a leak. It doesn’t remove it.</strong> It looks for patterns, so it will miss some sensitive details and sometimes flag harmless ones. It doesn’t cover desktop or phone apps, browsers without the extension, AI sites it doesn’t support, or the contents of files. AI sites change without notice, which can stop checks from working until we update the extension. People can turn it off.</p>
    <p>You remain responsible for your own data protection, contracts and legal duties. The policy and report Blotward produces are a starting point, not legal advice or a certification.</p>

    <h2>Your responsibilities</h2>
    <ul>
      <li><strong>Tell your team.</strong> Before anyone installs the extension, tell them what it records and get any consent or consultation your law requires. Our <a href="/privacy">privacy policy</a> lists what is recorded.</li>
      <li>Only connect people who work for you, and only use the records to protect information and manage the use of AI tools at work.</li>
      <li>Keep your password and invite link safe. Anyone with the link can join your account.</li>
      <li>Don’t break the law with Blotward, attack it, or try to reach another company’s data.</li>
    </ul>

    <h2>Trial, price and renewal</h2>
    <ul>
      <li>The trial lasts ${plural(trialDays, 'day')} and needs no card. When it ends, protection pauses unless you choose a plan. You are not charged automatically.</li>
      <li>${Object.values(plans).map((p, i) => `${i ? ' ' : ''}${p.name} costs ${money(p.month)} a month or ${money(p.year)} a year, for up to ${p.seats} people.`)} Prices are in US dollars. Taxes may be added.</li>
      <li><strong>Plans renew automatically</strong> each month or year, at the price then in force, until you cancel.</li>
      <li>You can cancel at any time from Billing. You keep access until the end of the period you’ve paid for.</li>
      <li>If you switch plans, the difference is charged or credited straight away.</li>
      <li>We don’t refund part-used periods, except where the law gives you that right.</li>
      <li>We’ll give at least 30 days’ notice before a price increase applies to you.</li>
      <li>If a payment fails and isn’t fixed, protection will pause.</li>
    </ul>

    <h2>Your data and our software</h2>
    <p>Your data stays yours. You allow us to use it only to run the service, as described in the privacy policy. We own Blotward, and you may use it while your trial or plan is active.</p>

    <h2>Ending the agreement</h2>
    <p>You can stop at any time, and ask us to delete your account at ${contact(l)}. We may suspend an account that breaks these terms or puts others at risk, and will explain why unless the law stops us. If we close the service, we’ll give at least 30 days’ notice and refund the unused part of anything you’ve paid.</p>

    <h2>Liability</h2>
    <p>As far as the law allows, Blotward is provided as it is, without other warranties. Neither side is liable for indirect losses or lost profits. Our total liability for any 12-month period is limited to what you paid us in that period.</p>
    <p>Nothing here limits liability that can’t legally be limited.</p>

    <h2>Law and changes</h2>
    <p>These terms follow the law of ${blank(l.law, 'state or country')}, and its courts handle disputes. If we make an important change, we’ll email you at least 30 days before. If you don’t agree, you can cancel before it applies.</p>
    <p>Contact: ${contact(l)}, ${blank(l.address, 'business address')}.</p>`);
}
