# Abdallah Bakhit CRM

Internal CRM for one company. UI copy is polite Egyptian Arabic, RTL. Plan, phases and business rules (BR-xx): `../ONBOARDING.md`; feature detail: `../docs/01-product-spec.md`.

- Commands are in `README.md`. Use `docker-compose`, not `docker compose` (the plugin is not installed on this machine). `pnpm test` and `pnpm e2e` share the `crm_test` database: never run them at the same time.
- Business rules live only in `src/server/domain`. A server action validates, calls one domain function and returns a `Result`; the domain function checks `assertCan`, changes data and calls `recordEvent` in one transaction.
- `src/lib/policy.ts` decides permissions. `customerScope` is its SQL twin: change both, `tests/scope.test.ts` compares them. `paymentScope` in `collections.ts` is the twin of `payments.read` (`tests/collections.test.ts`): collections staff see payments of customers whose file is closed to them.
- `normalizeArabic` and the SQL function `ar_normalize` must stay equal (`tests/db.test.ts`).
- The customers list is fully described by its URL: `src/lib/customer-query.ts` parses it for the page, the export and saved views.
- Uploaded files live in `STORAGE_DIR` and are only served by `/api/files/[id]`, which checks access to the customer.
- A customer moves between stages only as a side effect of a rule: `winDeal` opens onboarding, `completeOnboarding` moves on to operations, `finishService` ends a one-time service, `startSubscriptions` starts the term 14 days after payment, `closeRefused` and `renewSubscription` end or continue it. Never set `customers.stage` anywhere else.
- `customer.read` also lets people see a customer nobody holds yet if they may claim it (BR-05). `NEEDS` in `src/lib/labels.ts` lists the slots of each stage; an open issue also needs a specialist.
- Open work follows the slot (`handOver`): tasks go with the operations owner, issues with the one specialist a customer has at a time. Never set `assigneeId` or `specialistId` without the slot.
- The latest `subscriptions` row is the live term. A renewal adds a new deal (`isRenewal`), its payments and a new term. `lockedAt` means the dates only move through `makeException` (BR-07).
- When a renewal is due comes from `urgency` and `alertFor` in `src/lib/journey.ts`, never from a number of days in a component: a one-month term warns at 15 days, longer ones at 30.
- Jobs are listed in `src/server/jobs/index.ts`. They take a Cairo day and must be safe to run twice, because they also run whenever the worker starts. The worker does not reload: restart it after changing one.
- To tell a colleague something, add it to `src/lib/notices.ts` and call `notify` in the same transaction.
- Boards use `src/ui/board.tsx`. Every drag must also exist in the card's menu, for keyboards and screen readers.
- Money is integer piasters. Times are `timestamptz`; calendar days are Cairo days (`cairoDay`).
- `src/ui/styles/system.css` and `tokens.css` are a faithful copy of the client's design system: do not edit them, add to `additions.css`. Colours only through tokens. Every new shared component also goes on `/design`.
- Icons are components, so a server page cannot pass one to a client component as a prop. `typecheck` and `build` do not catch this: open the page.
- Pages not built yet are listed in `src/lib/nav.ts` with their `phase` and served by `(app)/[...slug]`. Remove `phase` when the real page lands, and start that page with `requirePage(href)`.
- A migration that has been applied is never edited; run `pnpm db:generate` for a new one.

@AGENTS.md
