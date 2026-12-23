# Abdallah Bakhit CRM

The company's internal system. The plan and the decisions behind it are in `../ONBOARDING.md`.

## Running it locally

You need Node 22+, pnpm and Docker.

```bash
pnpm install
cp .env.example .env      # first time only; set AUTH_SECRET using: openssl rand -base64 32
pnpm local                # database + mail + app + worker
pnpm db:seed              # in a second terminal, first time only: demo data
```

| | |
|---|---|
| App | http://localhost:3100 |
| Mail (every message the system sends lands here) | http://localhost:8035 |
| Postgres | `127.0.0.1:5440` |

Uploaded files are stored in `./storage` (change it with `STORAGE_DIR`).

`pnpm db:seed --reset` wipes all local data and starts over. The command refuses to run against any database that isn't on your machine.

## Demo accounts

The password for all of them is `Bakhit-local-2026`, and every email ends in `@abdallah-bakhit.com`.

| Email | Who |
|---|---|
| `gm` | General manager: sees everything |
| `sales.manager` · `relationship.manager` · `operations.manager` | Department managers |
| `viewer` | Sales department viewer: can look but not edit |
| `sales` · `sales2` · `onboarding` · `accounts` · `collections` · `operations` · `technical` | Employees |

## What the system does on its own

The worker runs these jobs on Cairo time, and also as soon as it starts:

- Starts a subscription 14 days after payment.
- Closes customers who declined to renew once their subscription ends.
- Opens the reports for the previous month.
- Sends renewal alerts.
- Closes a shift that nobody ended after 14 hours, at the person's last action in the system, and flags it for their manager.
- Every hour of a working day, looks for whatever waited longer than its limit in the settings. The owner and their manager are told once, and the general manager too once it passes twice the limit.
- Tells each deal owner at 9 AM how many of their deals need follow-up.

Every minute, it also checks for reminders and snoozed items that are due.

To see a future day without waiting for it (on your machine only; the changes really are saved to your local data):

```bash
pnpm job                             # list the jobs
pnpm job reports.open 2027-01-01     # open the December reports
pnpm job renewals.alert 2027-01-05   # the alerts that will go out that day
pnpm job deadlines.check 2027-01-05  # who hears that something is late on that day
```

## Website leads

The website's server sends each request to `POST /api/leads` with the secret `LEADS_TOKEN` (from `.env`). This secret is for the server only: never put it in code that reaches the browser.

```bash
curl -X POST http://localhost:3100/api/leads \
  -H "Authorization: Bearer $LEADS_TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"مطعم التجربة","contactName":"منى","phone":"01012345678","email":"owner@example.com",
       "service":"إدارة الحساب والسمعة","branches":[{"name":"فرع المعادي","city":"القاهرة"}],"message":"محتاج عرض سعر"}'
```

Only `name` and `phone` are required. `service` is matched against the service names in the system, which are in Arabic.

The response is `201` for a new customer. It is `200` if the phone number is already registered (the request is added to their file, and a lost customer goes back to follow-up) or if the same request was sent twice. To try it out, `pnpm lead` sends a fake request.

## Production server

Everything goes through one command: `./deploy/crm`. Run it alone to see the list of options. Its prompts and messages are in Arabic.

### Before you start

1. **A server** running Ubuntu with 4 GB of RAM and at least 40 GB of disk, with Docker (`curl -fsSL https://get.docker.com | sh`) and Git installed. Open ports 80, 443 and 22 only.
2. **A domain** such as `crm.example.com`, with an A record pointing to the server's address. If the domain is on Cloudflare, set it to "DNS only". Otherwise all employees look like a single device to the system, and they share one login attempt limit.
3. **An email service** (Resend, Brevo, Amazon SES…) with your domain verified in it. Without one, nobody can confirm their email or change their password. It gives you a URL in this form: `smtps://user:password@host:465`.

### First time

```bash
git clone <repo URL> && cd bakhit-system
./deploy/crm init                                 # asks you 4 questions and generates the secrets itself
./deploy/crm up                                   # takes a few minutes the first time
./deploy/crm setup you@example.com Full Name      # the general manager's account; the password is shown once
./deploy/crm backup && ./deploy/crm rehearse      # the first backup, and a check that it can be restored
```

Then open the domain, sign in and review "إعدادات السيستم" (System settings): the services, plans and requirements start from a default list. Employees can create their own accounts from the sign-in page for you to approve, or you can send them an invitation.

**Copy `deploy/.env` to a safe place off the server.** If it is lost, backups can still be restored, but you will have to create new settings.

### Day to day

| To | Run |
|---|---|
| Deploy the latest version of the code | `./deploy/crm update` (takes a backup first; pages pause for a second or two) |
| Check whether it's running | `./deploy/crm status` and `./deploy/crm logs web` (or `worker` or `backup`) |
| Let somebody back in who lost their phone and backup codes, when no manager can reset it | `./deploy/crm unlock name@example.com` |
| Apply a change to `deploy/.env` | `./deploy/crm up` |

Notifications on phones need nothing more to set up. They work only on the real `https://` address (or `localhost`), and the server has to be able to reach the internet: they travel through the services of Google, Apple, Mozilla and Microsoft, encrypted so that only the phone can read them.

To be notified when the system goes down, add `https://<domain>/api/health` to any monitoring service (UptimeRobot, for example). A 200 response means it's up.

### Backups

Every day at 3:30 AM Cairo time, the whole database is saved as a compressed file, along with the uploaded files, in `deploy/backups`. Backups are kept for 30 days. If more than a day passes without one, the general manager gets an email.

**You need a copy off the server**: if the server itself is lost, the backups on it are lost too. Create a **private** bucket in Cloudflare R2 or Backblaze B2, fill in the four `BACKUP_S3_*` lines in `deploy/.env`, then run `./deploy/crm up` and `./deploy/crm backup`.

```bash
./deploy/crm backups                          # list the backups
./deploy/crm rehearse                         # opens the latest backup separately and checks it's complete, without touching the data. Do this monthly
./deploy/crm restore db-2026-12-22.dump       # replaces the current data with it, after checking it and asking you to confirm (type نعم)
```

If the whole server is lost: on a new server, run `init` and `up`. Copy the database file from the bucket to `deploy/backups/`, and the `files` folder to `deploy/backups/files/`. Then run `restore`. Unless you put the old `AUTH_SECRET` back into `deploy/.env`, also run `./deploy/crm unlock --all`: two-step sign-in codes cannot be read with a new one, so everybody who uses them would be locked out.

## Checks

```bash
pnpm typecheck && pnpm lint
pnpm test                 # rules and database, on a separate database called crm_test
pnpm e2e                  # browser tests against the production build (needs Google Chrome)
```

`pnpm e2e` covers signing in, joining, customers, the pipeline, operations, renewals, reports, collections, chat (with two browsers) and a manager's day. It also checks every page in both themes, with screen reader and keyboard use.

`pnpm test` and `pnpm e2e` share the same test database, so run them one after the other.
