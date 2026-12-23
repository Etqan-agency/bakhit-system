# Abdallah Bakhit CRM

Internal CRM for one company. UI copy is polite Egyptian Arabic, RTL. Plan, phases and business rules (BR-xx): `../ONBOARDING.md`; feature detail: `../docs/01-product-spec.md`.

- Commands are in `README.md`. Use `docker-compose`, not `docker compose` (the plugin is not installed on this machine). `pnpm test` and `pnpm e2e` share the `crm_test` database: never run them at the same time.
- Business rules live only in `src/server/domain`. A server action validates, calls one domain function and returns a `Result`; the domain function checks `assertCan`, changes data and calls `recordEvent` in one transaction.
- `src/lib/policy.ts` decides permissions. `customerScope` is its SQL twin: change both, `tests/scope.test.ts` compares them. `paymentScope` in `collections.ts` is the twin of `payments.read` (`tests/collections.test.ts`): collections staff see payments of customers whose file is closed to them.
- `normalizeArabic` and the SQL function `ar_normalize` must stay equal (`tests/db.test.ts`).
- The customers list is fully described by its URL: `src/lib/customer-query.ts` parses it for the page, the export and saved views.
- Uploaded files live in `STORAGE_DIR` and are only served by `/api/files/[id]`, which checks access to the customer or to a conversation the file was sent in.
- A customer moves between stages only as a side effect of a rule: `winDeal` opens onboarding, `completeOnboarding` moves on to operations, `finishService` ends a one-time service, `startSubscriptions` starts the term 14 days after payment, `closeRefused` and `renewSubscription` end or continue it. Never set `customers.stage` anywhere else.
- `customer.read` also lets people see a customer nobody holds yet if they may claim it (BR-05). `NEEDS` in `src/lib/labels.ts` lists the slots of each stage; an open issue also needs a specialist.
- Open work follows the slot (`handOver`): tasks go with the operations owner, issues with the one specialist a customer has at a time. Never set `assigneeId` or `specialistId` without the slot.
- The latest `subscriptions` row is the live term. A renewal adds a new deal (`isRenewal`), its payments and a new term. `lockedAt` means the dates only move through `makeException` (BR-07).
- When a renewal is due comes from `urgency` and `alertFor` in `src/lib/journey.ts`, never from a number of days in a component: a one-month term warns at 15 days, longer ones at 30.
- Jobs are listed in `src/server/jobs/index.ts`. They take a Cairo day and must be safe to run twice, because they also run whenever the worker starts. The worker does not reload: restart it after changing one.
- To tell a colleague something, add it to `src/lib/notices.ts` and call `notify` in the same transaction. The bell and the board show one list, `needsYou` in `needs.ts`: notices, notes, due reminders and unread announcements, minus what was snoozed.
- Rooms of customers and their members are written only by database triggers (migration 0006) that follow `customers` and `customer_owners`. `roomScope` in `rooms.ts` decides who reads a conversation. A manager who reads without being a member gets no `room_members` row (BR-15).
- Changing and removing messages (`messages.ts`, BR-26, BR-27): `rightsOver` in `chat.ts` decides, for the screen and for the change. A removed message keeps its row with an empty body, so every count or list of messages has to leave out `removed_at`. A notice about a message carries its `messageId`, because it is rewritten and deleted with it.
- The board is computed: `dayOf` in `day.ts` reads what is to be done from the customers, nothing stores it. The order comes only from `RANK` in `src/lib/work.ts`. Putting off uses `snoozes` with the keys described there; `now:<key>` hides a suggestion, `morning` the summary.
- Whoever stands in for a colleague on leave has `actor.covers`. Ask `standsFor(actor)` for "whose work is this", never `actor.id`, in the policy and in its SQL twins.
- Handing out by load (BR-18) is `shareOut` in `src/lib/share.ts`; it only proposes. `handOut` in `customers.ts` is the one place owners change for many customers, and it skips the ones that changed hands meanwhile.
- `/team/permissions` is computed from `can()` in `src/lib/reach.ts`. A new action in the policy gets a line there.
- Services, plans, templates and lost reasons are never deleted, only switched off: new choices filter on `active`, existing customers keep theirs.
- Working time (`time.ts`): `shifts` is being at work, `time_entries` is what it went on. One open row each per person is held by partial unique indexes, and every change first locks the person's `users` row. Nobody edits their own hours (BR-22), and finishing a task, leaving or switching an account off stops the clock through `stopTimersOn` and `leave`. A shift belongs to the Cairo day it began. Hours typed by hand become a moment only through `cairoAt`.
- "أرقام الشركة" (`company.ts`) is counted from deals, terms and payments each time, nothing is stored. A period and what it is compared with come only from `spanOf` in `src/lib/span.ts`. `tests/company.test.ts` counts every figure a second time from the rows: a changed definition changes in both.
- Limits on waiting (`deadlines.ts`, BR-24, BR-25): what is late is computed from the customers, `escalations` only remembers what was already told. Kinds are in `src/lib/deadlines.ts`, the numbers in the settings through `readRules`. Waiting is measured only with `workingTime`, never by subtracting dates. A new kind needs its query in `waiting()` and a moment it began to wait that moves when somebody acts.
- Employee notes are never shown to a customer or put into a text meant for one (BR-17).
- Live updates: `announce` in `src/server/live.ts` sends a hint inside the transaction, `/api/live` passes it on, `src/ui/live.tsx` reloads the page's data. `recordEvent` and `notify` already announce. A hint never carries content.
- Inside a transaction, queries run one after the other, never in `Promise.all`: a transaction has one connection.
- Boards use `src/ui/board.tsx`. Every drag must also exist in the card's menu, for keyboards and screen readers.
- Money is integer piasters. Times are `timestamptz`; calendar days are Cairo days (`cairoDay`).
- `src/ui/styles/system.css` and `tokens.css` are a faithful copy of the client's design system: do not edit them, add to `additions.css`. Colours only through tokens. Every new shared component also goes on `/design`.
- Icons are components, so a server page cannot pass one to a client component as a prop. `typecheck` and `build` do not catch this: open the page.
- Every page of the shell is listed in `src/lib/nav.ts` and starts with `requirePage(href)`.
- `tests/rules.test.ts` guards BR-17, BR-19 and BR-20 over the source itself: a new domain function that writes without `recordEvent` fails until it is on its list with a reason, and so does a new reader of `employeeNotes`.
- `src/proxy.ts` sets the Content-Security-Policy: an inline script or anything loaded from another domain is blocked. Everything the app needs is served by the app.
- `e2e/accessibility.spec.ts` runs axe on every page in both themes. A new page goes on its list. An icon button needs a name, a pop-up panel an `aria-label`, the last column of a table `ActionsHead`.
- Production is `Dockerfile` + `deploy/` and is run only through `deploy/crm`. The worker and scripts are bundled by `deploy/bundle.mjs`; `STANDALONE=1` belongs to that build alone, `next start` and the browser tests build without it. After changing anything in `deploy/backup`, rehearse a real restore with uploaded files: `cp -n` in that image silently copied nothing.
- Two-step sign-in (`security.ts`, BR-28, BR-29) is Better Auth's `twoFactor` plugin. Codes are checked, counted and locked by the plugin; never compare one yourself. A page asks `requireUser`, everything else (`action`, uploads, `/api/*`) asks `activeUser`: both hold back whoever still has to set it up. `currentUser` does not, so it is only for the sign-in pages. Secrets are encrypted with `AUTH_SECRET`: after changing it, nobody's codes work until `deploy/crm unlock --all`.
- Notifications on devices (BR-30): `notify`, `addNote`, announcements and private messages put a key in `pushes` (`push.ts`) in their own transaction; the worker's loop calls `sendPushes` (`pushing.ts`) every 5 seconds. Only the key is stored: the words are read through `needsYou` when it leaves, so what was read or removed is never sent. Text for a locked screen comes only from `letterOf`; one that would quote an employee note needs `discreet`. A device belongs to its session and is deleted with it. The server contacts only the browsers' services listed in `web-push.ts`. The signing key is made from `AUTH_SECRET`.
- `public/sw.js` is not built: plain JavaScript, the same names as `Letter` in `src/lib/push.ts`, and it never caches pages.
- The sign-in limit counts per address, and only starts over after a quiet window. The browser tests give every sign-in its own address (`e2e/helpers.ts`).
- A migration that has been applied is never edited; run `pnpm db:generate` for a new one.

@AGENTS.md
