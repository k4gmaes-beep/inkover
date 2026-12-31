# Putting Blotward online

This uses [Render](https://render.com). Everything happens in your browser, and Render handles the secure connection, encrypted disk and restarts. Prices and steps checked on 31 December 2026.

**Cost:** about $7.25 a month (a $7 server and a 1 GB disk at $0.25), plus a domain name, usually $10–20 a year. Stripe also takes a fee from each sale.

**Do steps 1–3 before inviting anyone.** The web address is built into the extension, so changing it later means everyone has to reinstall.

The server, repository and database file are still called `inkover`, the product's first name. Customers don't see the last two, and the `onrender.com` address forwards to your domain once you add it. **Don't rename them:** a new service name in `render.yaml` creates a second, empty server.

## 1. Choose where your data lives

Open `render.yaml` and check `region`. It is set to `oregon` (US). The others are `ohio`, `virginia`, `frankfurt` and `singapore`. Pick the one nearest your customers; for EU customers, choose `frankfurt`. **You can't change this later.**

## 2. Create the server

1. Sign up at [render.com](https://render.com) with your GitHub account, and add a payment card. Disks aren't available on the free plan.
2. Choose **New > Blueprint**, then **Connect** beside the `inkover` repository.
3. Check the summary shows one web service and one disk, then choose **Deploy Blueprint**.
4. After a few minutes, open the `onrender.com` address Render shows. You should see the Blotward home page.

From now on, each change on GitHub goes live by itself once its tests pass. Updates cause a short pause, usually under a minute; browsers with the extension keep their last rules meanwhile.

## 3. Add your domain

1. Buy a domain from any registrar. `app.your-domain.com` works well for the app.
2. In Render, open the service's **Settings**, find **Custom Domains** and choose **Add Custom Domain**.
3. Add the DNS record Render shows you at your registrar, then choose **Verify** in Render.
4. In the service's **Environment** page add `APP_URL` = `https://app.your-domain.com` and save.

The `onrender.com` address now forwards to your domain. Leave it switched on.

## 4. Add your keys

All of these go in Render's **Environment** page. **Never put them in GitHub: the repository is public.**

| Name | Value |
| --- | --- |
| `EMAIL_API_KEY`, `EMAIL_FROM` | From [resend.com](https://resend.com), after verifying your domain there |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | From Stripe. Save both at once: the app won't start with only the first |
| `LEGAL_NAME`, `LEGAL_ADDRESS`, `CONTACT_EMAIL`, `GOVERNING_LAW`, `HOSTING` | Your business details. For `HOSTING`, for example `Render, United States` |
| `POLICIES_EFFECTIVE` | A start date, only after a lawyer has reviewed both pages |

For Stripe:

1. Start in **test mode**. Copy the secret key.
2. Add a webhook to `https://app.your-domain.com/api/stripe/webhook` with the events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`. Copy its signing secret.
3. In the customer portal settings, turn cancellation on and plan switching off, and save.
4. Buy a plan on your own site with card `4242 4242 4242 4242`, any future date and any code. Billing should show the plan. Then cancel it.
5. Repeat 1–3 in **live mode** and replace both keys. Test-mode customers don't carry over, so use a fresh account from here.

## 5. Check it

On your computer, in the project folder:

```bash
npm run check-live -- https://app.your-domain.com
```

It lists what is ready and what is left. Compare the address it reports with what a "what is my IP" site shows: if they differ, everyone could share one signup limit, so fix that before launch.

## 6. Know when it breaks

- In Render's notification settings, turn on emails for failed deploys and unhealthy services.
- Add a free uptime monitor pointed at `https://app.your-domain.com/healthz`.
- Search the logs for `BACKUP FAILED` now and then.

## Backups

The app saves a checked copy of its database every day and keeps the last 7, in `/data/backups`. Render separately copies the whole disk daily and keeps 7 days.

**To restore:** open the service's **Shell** in Render.

```bash
npm run restore
```

```bash
npm run restore -- inkover-2027-01-31T04-00-00Z.db
```

Then restart the service from Render. Anything newer than the backup is lost, and the replaced database is kept beside it. If the disk itself is lost, restore a Render disk snapshot first, then run the steps above, because a snapshot can catch the live database halfway through a write.

**These copies all sit with one company.** Once you have paying customers, download a copy each month to an encrypted place you control. It holds customer data, so treat it that way.

## When you outgrow this

One small server is plenty to start with. The database is a single file, so the app must run as one copy. If you ever need several, move to Postgres and a shared rate limiter. Before that, simply choose a bigger plan.
