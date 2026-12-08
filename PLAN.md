# HCB Search Explorer: plan

Refined from `HCB Search Explorer rough plan.md` on 2026-12-05, after checking HCB's source (`app/api/api/v3.rb` and `app/api/api/entities/*`, commit 2b7a25573) and a handful of live API calls.

## Decisions so far

- Phase 1 (done): a snapshot crawl and the search UI. Phase 2 (done): an always-on worker that runs everything on its own, plus the full backfill.
- The first crawl is a subset: the full org list plus about 100 orgs (HQ, some big ones, a random spread of small ones). The full backfill waits until search feels right.
- Search is HCB-wide by default, including `user:`. Filters narrow it down. The HCB team is okay with it (miggy checked, 2026-12-05).
- Stack: Bun + TypeScript, the local Postgres 18 with `pg_trgm`, SvelteKit for the web app. No Docker (disk is tight).

## What the API actually returns

Transactions come from `/organizations/:id/transactions?per_page=100&page=N&expand=...`.

- Expand list (all allowed values): `card_charge, ach_transfer, wise_transfer, wire_transfer, donation, transfer, check, invoice, check_deposit, reimbursed_expense, hcb_fee`. The rough plan missed the last four, and `wire_transfer` carries a beneficiary.
- Types seen in HQ: `card_charge, transfer, bank_account_transaction, reimbursed_expense, ach_transfer, check, donation, card_grant, wire_transfer, invoice, wise_transfer`, and `null` for old check deposits.
- Where the names sit:

| Field | Source |
| --- | --- |
| user | top-level `user`, else the linked object's `user` (wire transfers only have the second) |
| beneficiary (`to:`) | `ach_transfer`, `wire_transfer` and `wise_transfer` `.beneficiary.name` |
| donor (`from:`) | `donation.donor.name`, `invoice.sponsor.name`, or the sending org for transfers (see below) |
| card | `card_charge.card.id` |
| status | linked object's `status` |
| local currency | `wise_transfer` / `wire_transfer` `.local_currency` + `.local_amount_cents` |

- `check` expands to `null` for at least some checks; the payee is only in the memo ("Check to ...").
- Anonymous donations already come back as `"Anonymous"` (`Donation#name`). The crawler stores donor `"Anonymous"` with `anonymous = true` (searchable with `is:anonymous`), and drops the donor avatar from `raw`.
- Transfers nested in a transaction listing never show `source_organization` (the entity hides it under `Transaction`), and the standalone transfer endpoint would cost one request per transfer. Instead, both sides of a transfer share the linked `xfr_` id, so `crawl link` pairs them locally: the incoming side gets the sender as donor, the outgoing side gets the receiver as beneficiary, and both get `counterparty_org_id`. Only crawled orgs can be paired. Unlisted orgs are followed: `/organizations/:id` answers for any transparent org, listed or not, so the worker looks up unpaired transfers one by one (`/transfers/:id` shows both orgs) and fetches every org id it finds. Transparent ones are stored with `listed = false` and crawled; private ones (transparency mode off, so a 404) are remembered in `org_refs`.
- Users have no endpoint. The `users` table is built from transaction users and org member lists (`users` on each org).
- Transaction IDs are HcbCode public IDs (`txn_...`), shared between a pending and a settled row, so a settled card charge upserts over its pending one. HCB's web page for a transaction is `/hcb/<id without txn_>`, and it redirects signed-out visitors to the login page, even for public orgs.
- A row on one org's ledger can name a different, unlisted org in `organization.id` (seen: a bank deposit on south-philly-community-fridge belonging to `org_5GuNQL`). Rows are stored under the ledger they were crawled from, and `raw` keeps the original.
- The listing can repeat an id across pages (flavortown: 4,206 rows fetched, 4,205 distinct, `x-total` 4,206). Both copies were identical and settled, one at the very top of page 1 where pending rows go, so it's most likely a stale pending entry rendered through its settled HcbCode. Nothing is lost; gate 1 counts repeats toward `x-total`.

Other endpoints (stored too, see `objects` and `activities` below):

- Each org has eleven list endpoints besides transactions: `cards, transfers, invoices, donations, ach_transfers, checks, wire_transfers, wise_transfers, check_deposits, reimbursed_expenses, hcb_fees` (`card_charges` repeats the transactions). They include records that never became a transaction, like canceled transfers and unpaid invoices, plus cards and their owners, which the transaction listing doesn't have. There are no public endpoints for card grants, sponsors, tags or followers.
- An org's `/transfers` list shows `source_organization` only sometimes and leaves out at least some of its outgoing transfers, so it can't replace the per-transfer lookups. Records are keyed by (id, org_id) in case one shows up under both orgs.
- A record's `transaction.id` doesn't always match the id the org's ledger uses for the same row (`xfr_2RseQ7K` names `txn_brHQr6m`, the ledger has `txn_evHqv2P`), and for a transfer it can be the other org's row, so records are matched to a transaction on the same org by `txn_id` or by the transaction's `linked_id`.
- `amount_cents` signs differ by kind (ACH out is positive, reimbursements negative), so records show amounts without a sign.
- `/activities` events: id, key (`disbursement.create`, `raw_pending_stripe_transaction.create`...), created_at, and optional organization, user and transaction.

Ordering and engines:

- The default engine builds `pending + settled` for the whole org in memory, then pages through it. That's why big orgs are slow (HQ pages take a few seconds each). Pages can shift while an org is being crawled, so the crawler upserts on `id` and re-reads `x-total` after each org.
- A second engine (`Models::LedgerTransaction`) is picked by a request header (`ENV_KEY` in `ledger_transaction.rb`). The crawler never sends it, and every row records `engine = 'default'`, so rows from the other engine can be told apart if that changes.

## Schema

- `orgs`: id, slug, name, category, website, logo, transparent, demo_mode, frozen, balance and raised fields, created_at, `txn_total` (last `x-total`), `txn_crawled_at`, raw, first/last_seen_at, stale.
- `users`: id, full_name, photo, admin, auditor, first/last_seen_at.
- `org_members`: org_id, user_id.
- `transactions`: id, org_id, date, amount_cents, memo, type, pending, user_id, user_name, beneficiary, donor, source_org_id, card_id, status, tags (text[]), receipt_count, receipts_missing, comment_count, local_currency, local_amount_cents, engine, raw, first/last_seen_at, plus a generated `search_text` (memo, user, beneficiary, donor) with a trigram index. Migration 002 renamed `source_org_id` to `counterparty_org_id` and added `linked_id` (the linked object's id, e.g. `xfr_...`).
- `transactions.source`: `'ledger'` for rows from an org's transaction list, `'feed'` for card swipes seen only in the activity feed (migration 009). Card grant spending lives on a grant ledger HCB doesn't list, so the feed is the only place it shows up. Feed rows are pending snapshots: the settled swipe gets a new transaction id and a new `chg_` id.
- Swipes on normal cards show up in the feed too. `ledger_dup` hides them: once `/card_charges/:id` gives the card, any card that appears on the org's ledger is a normal card (a 60-swipe sample: grant swipes' cards never did). Before the lookup, a ledger swipe by the same person for the same amount within 5 days counts. Lookups for swipes by people who also swipe on that org's ledger go first. During the first passes they trickle (40 per 2 minutes) while the queue is busy; once it's quiet every swipe gets looked up (260 per 2 minutes, each lookup is fast), since the history walk is held back by HCB's response times rather than the request budget.
- `org_parents` (migration 010): child → parent links from each org's public `/:slug/sub_organizations.csv`, read about monthly (30 orgs every 10 minutes). HCB's `/organizations` list uses `Event.indexable` while per-org endpoints use `Event.transparent`, so some public orgs only show up in a parent's CSV (17 under HQ on 2026-12-06). New ids go to `org_refs` and discover crawls them.
- Directory fields on `orgs` (migration 010): description, country, continent, missions, climate, partners, from the undocumented `/api/v3/directory/organizations`, once a day.
- `export_rows` (migration 011): each small org's public CSV export (`/exports/:slug.csv`, streams only for orgs with 300 or fewer canonical transactions; bigger ones redirect to an email form, which we never follow). It's the only public source for transaction categories. Rows have no id, so they're matched one to one to ledger rows by date, amount and memo (99% matched in a first sample), and the category is copied onto `transactions.category_slug/label`. Search has `category:`. Refetched when the ledger changed, at most weekly, 30 orgs every 2 minutes.
- `payments` (migration 012): each org's payments page (HTML: `/:slug/transfers`, which redirects to `/:slug/payments` for orgs on HCB's newer page). Every outgoing check, ACH, wire, Wise, PayPal and newer "payment" with its status, recipient and "For" text, including failed and rejected ones that never reach the ledger. HCB transfers are skipped (the ledger has them). Rows have no id, so they're keyed by kind and creation time and paired with ledger rows of the same amount whose date is up to 30 days later (a name in the memo wins). Check and PayPal recipients are copied into `transactions.beneficiary`, which the API leaves empty (though most check memos already say "Check to ..."). Refetched when a new outgoing payment shows up on the ledger; orgs whose page needs a login (`payments_state = 'denied'`) are retried monthly.
- `card_grants` (migration 012): each org's card grant list (HTML: `/:slug/card_grants/card_overview`, only rendered with a `Turbo-Frame` header, 200 per page). Status, creation time, recipient's first name, purpose, amount and balance, keyed by the grant id in its HCB link. `funding_txn_id` pairs a grant with the "Grant to ..." ledger row (same amount, within 3 days; top-ups break this). Refetched on new grants, weekly while any are active.
- Grant recipients and cards (migration 016): the grant list shows each recipient's avatar, and every user's photo URL is unique, so `recipient_photo` sets `card_grants.user_id`. The cards API lists grant cards like any other card with no grant flag, so `grant_cards` works out which cards are grant cards: walking the recipient's cards in that org in issue order, a card belongs to a grant created before it that has no card yet. One such grant gives the pair; several (grants sent together, accepted in any order) mark it a grant card of an unclear grant. Cards that swiped on the ledger are normal cards. Checked against grants whose card came from lookups: about 97% of pairs right, and nearly every grant card caught either way. It's for display only (org and user pages list grants and leave grant cards out of their cards); swipes join grants only through lookups. Rebuilt every card-grants round.
- `card_grant_items` (migration 012): a grant's spending page (`/grants/:id/spending`, public when the org is). Rows have no transaction ids, so card charges are paired with feed swipes by amount and merchant within 5 days (the feed has the authorization time, the page the settled time), setting `transactions.card_grant_id`. Each grant has its own card, so once one of a grant's swipes has its card looked up, every swipe on that card joins the grant. The page's receipt and comment badges are current (the feed's counts are from the moment of the swipe), so they're copied onto the matched swipes (migration 014); no receipt badge means receipts are optional. Fetched for grants that spent money, again whenever the balance moves. Search has `grant:<id>`.
- `html_errors` (migration 013): HTML pages that didn't parse. Each parser checks the table headers and row shape first, so a template change throws instead of looking like an empty page. The failure is recorded and logged, that org or grant is skipped until its next refetch, and after 5 failures in 6 hours that page type pauses. `/status` shows a warning with the latest failing URL.
- Seen but not crawled yet (HTML pages): team roles, contractors, donor leaderboards (donations already name donors). Org and announcement ids may be guessable, but that would reach non-public orgs, so it's off the table.
- `activities`: every activity feed event (id, key, created_at, org_id, user_id, txn_id, raw), indexed by time, org, user, transaction and key. Transaction times come from here.
- `objects`: records from the eleven per-org endpoints, keyed by (id, org_id): kind, txn_id, status, amount_cents, happened_at, name (card name, recipient, donor or sponsor; anonymous donors stay "Anonymous"), user, other org, raw, first/last_seen_at, deleted_at. Trigram index on name.

## Crawler

- `crawl orgs`: all 74 org list pages, upsert orgs, users and members.
- `crawl txns --orgs a,b,c` or `--sample N`: page through each org's transactions, upsert, then record `x-total`.
- `crawl link`: pairs transfer sides between crawled orgs (runs after `txns` and `subset` too).
- `crawl check`: gate 1, compares stored rows per org to `txn_total`, reports repeated ids separately, and lists orgs whose last crawl failed.
- Rate limit: a sliding-window limiter at 850 requests per 5 minutes (85% of HCB's limit, leaving room for a browser on the same IP; it was 600 until the first records pass), at most 170 in any minute, up to 8 requests in flight, and backoff on 429. Generic User-Agent.

## Search syntax

One box, free text plus filters. Unknown `key:value` pairs are treated as free text.

| Filter | Matches |
| --- | --- |
| free text | substring of memo, user, beneficiary, donor or org name; every word must match |
| `memo:` | memo only |
| `user:` | user name or `usr_` id |
| `to:` / `from:` | beneficiary / donor (donor, sponsor or source org) |
| `org:` | org slug, name or `org_` id |
| `type:` | transaction type |
| `amount:` | dollars, absolute value: `amount:50`, `amount:>50`, `amount:<=10`, `amount:100..500` |
| `is:` | `pending`, `settled`, `income`, `expense` |
| `has:` | `receipt`, `comments`, `tag` |
| `is:missing-receipt` | HCB requires a receipt and there isn't one |
| `tag:` | tag label |
| `grant:` | a card grant's spending and its funding row, by grant id |
| `card:` | swipes on one card, by its `crd_` id |
| `grant-status:` | the same for every grant with that status: `active`, `invited`, `returned`, `expired`, `converted`, `frozen`, `fraudulent` |
| `after:` / `before:` / `on:` | date, inclusive; `2026-11` and `2026` work too |
| `-filter:value` | negates any filter |

Quotes group words: `user:"zach latta"`. Results show totals for the current query, facets (org, type, user, month) and link each row to HCB plus the org and user pages here. The query lives in the URL.

Bare `/` is the front page: a big search box and the 12 newest feed events. Browsing every transaction with no query is `/?mode=transactions`. A plain-words query (no filters) also shows the top 4 organizations and users by name, and every tab gets a match count. Applied filters show as removable links above the results; facets show their top 5 and hide under 20 results. Org and user pages split into tabs (`?tab=grants|cards|payments|members|activity|suborgs|records` for orgs, `?tab=cards|grants|activity` for users), with transactions as the default. The payments tab lists the org's payments page, including rejected and canceled payments that never became a transaction. A search narrowed to one `grant:` or `card:` opens with that grant's or card's header: status, who it's for, and for grants what was given, spent, came back and is left. People show with their HCB photo wherever they're named in a table.

Tabs above the box switch to other modes (`?mode=orgs|users|cards|grants`), which match plain text on names: organizations (name, slug, description; biggest balance first), users (busiest first, with their orgs and spending), cards (owner or name, newest first; spending counts feed swipes too, so grant cards add up) and card grants (recipient, purpose or status word, newest first). The text carries over when switching tabs.

Ctrl/Cmd+K (or the Search button in the header) opens a quick search from any page: up to 5 organizations, users, cards, card grants and transactions (memos, from 3 letters) via `/api/quick`, each group linking to its full tab, plus the site's pages. An HCB id or slug gets a "Go to" row first, using the same lookup as `/<id>` URLs.

## Worker

`bun run start` (or `bun run dev`) runs migrations, the web app and the worker. The worker holds a Postgres advisory lock so only one runs, and keeps its work in a `jobs` table (one queued job per kind and org, highest priority first), so a restart resumes where it stopped.

| Schedule | Every | Requests | What it does |
| --- | --- | --- | --- |
| org list | hour | 74 | Refresh listed orgs, re-check orgs that left the list, queue a full crawl (priority 10) for any org never crawled. The first run is the backfill. |
| hot | minute | 1 to 3 | Read `/activities`, queue a recent crawl (priority 100, last 3 days) for orgs that changed |
| count check | 5 minutes | 100 | ~6h cycle over all crawled orgs, skipped while the queue has 20+ jobs or until the history walk and first records pass finish. A mismatch first queues a 30-day recent crawl; a second mismatch in a row queues a full crawl. |
| rescan | day | varies | Recent crawl of the last 30 days for orgs with transactions in that window (priority 20) |
| discover | 10 minutes | up to 90 | Look up 60 unpaired transfers (skipped while the queue is busy or the first passes run) and fetch up to 30 new org ids |
| unlisted | day | 1 per org | Refresh unlisted orgs directly |
| activity history | non-stop | 30 per run | Walk `/activities` (410k events) once, newest first, 50 per page (HCB takes ~0.3s per event and 100 per page hit its 30s timeout on deep pages), 4 pages in flight by default (`ACTIVITY_CONCURRENCY`), cursor kept as an event offset, storing every event and noting org ids we don't have. Deep pages take HCB ~13s (offset paging), so the whole walk takes about 3 to 4 hours. Skipped while the queue is busy. |
| objects | 3 minutes | 11+ per org | Top the queue up to 150 orgs whose records are missing or a week old (priority 5, so these run only when nothing else is queued, and they don't count toward "busy"). Each job fetches the per-org endpoints that can have records (orgs with no transactions: only cards and invoices, the only kinds found in 40 sampled orgs like that; otherwise donations, fees and reimbursements only when the org has that type of transaction, since none showed up without one in the first 433 orgs), marks records it didn't see as deleted when that list's `x-total` matched, and notes other org ids for discovery. The first pass is about 50k requests. |
| link | 2 minutes | 0 | Pair transfers when a crawl finished |
| payments | 5 minutes | 1+ per org | 20 orgs' payments pages (HTML, 100 per page), see `payments` above. 854 orgs send money out this way, so the first pass is ~900 requests. |
| card grants | 5 minutes | 1+ per org | 10 orgs' card grant lists (HTML, 200 per page). ~330 orgs, ~33k grants, so a few hundred requests in all. |
| grant spending | 2 minutes | 40 to 300 | Spending pages of grants that spent money, again when the balance moves. Nearly every grant has spent something, so the first pass is ~30k requests. Swipes these pages match are known grant swipes, so feed cards only looks up one per grant (to learn its card) and never marks them as ledger copies, and it holds off on other swipes in orgs whose grant pages aren't all fetched yet. Up to 300 a round. |

A full crawl skips its trailing `x-total` check on single-page orgs, and marks the org's rows it didn't see as deleted (`deleted_at`; they stay searchable with `is:deleted` and get unmarked if HCB lists them again), but only when distinct ids plus repeats equal an `x-total` that held still during the crawl.

## Times

HCB's `date` is a day only, and stays the date used for filters and sorting. `occurred_at` adds the best time available, used to break ties within a day and shown in the viewer's time zone:

1. the linked object's timestamp (`time_source = 'linked'`): transfers, donations, ACH, Wise and wire transfers, invoices, reimbursements, fees and some checks. It's when that object was created, which can be days before the settled date.
2. the earliest activity feed event for the transaction (`'activity'`), from the hot loop going forward and the history walk going back. This is the only source for card charges (`raw_pending_stripe_transaction.create` is the swipe).
3. nothing: card grants, bank transactions and anything the feed never mentioned stay date-only.

Results only show a time under the date when it falls within about a day of it; the transaction page always shows it, with its source.

## Design system

Restrained and conventional. Color only where it means something. No pills, gradients, shadows-as-decoration or eyebrow labels. System font.

- **Type scale** (`--fs-*` in app.css, base 15px): xs 12px (table headers, labels under figures), sm 13px (meta lines, nav, tabs), md 15px (body), lg 18px (section headings, figures), xl 24px (page title). Weights 400 and 600 only.
- **Spacing:** rem steps 0.25, 0.5, 0.75, 1, 1.5, 2, 3. More space above a heading than below it.
- **Width:** `main` caps at 1160px. The transfers page is full width.
- **Lavender** (`--accent` #D7BAFF, `--accent-ink` #3F0A87 text) only marks state or the main action: current nav item and tab (ink underline), primary button, row hover tint (`--hover`), focus ring (ink), text selection, the palette's highlighted row. Never decoration.
- **Light and dark:** every color token in app.css is a `light-dark()` pair. The page follows the system unless `data-theme` on `<html>` says light or dark; the footer switch (System, Light, Dark) saves it in localStorage and app.html applies it before the first paint. `--accent` stays lavender in both, so text on it uses `--on-accent` (always #3F0A87). `--accent-ink` is for ink on the page background and turns lavender in dark. The transfers canvas resolves tokens through a probe element and repaints on a theme change. Never hardcode a color: add a token pair.
- **Links:** accent-ink with no underline, underlined on hover. Links inside sentences (`p a`, `dd a`) keep an underline. In table rows, where nearly everything is a link, they read as text and turn ink on hover.
- **Focus:** a 2px ink outline on `:focus-visible`. Inputs get an ink border plus a lavender halo.
- **Tables:** one global style. Horizontal hairlines only, header 12px 600 muted, right-aligned tabular `.num` cells, lavender hover tint on rows. Components don't restyle `th`/`td`. Wide tables sit in `.scroll` so the page never scrolls sideways.
- **Tabs** (`Tabs.svelte`): plain text links, count after the label in muted text, ink underline on the current one. Used for search kinds, feed kinds, org and user pages.
- **Page header** (`PageHeader.svelte`): a breadcrumb link (no icon), the title (with logo or photo when there is one), one facts line, then up to 4 figures as plain label/value pairs (value 18px 600 tabular, label 12px muted below). No boxes, no accent.
- **Icons** only for types, kinds, warnings, external links and loading.
- **Phone** (under 720px): header in one row with the tagline hidden. Transaction rows become two lines (memo and amount, then date, org and person). Filters go behind a "Filters" button.
- **Words:** "card swipe" for card charges. Rows only seen in the activity feed are "from the activity feed", never "not on the ledger".

## Stats

`/stats` sums public orgs only, cached for 5 minutes. Traps to keep out of any total:

- `total_raised_cents` counts money moving between orgs: summed across orgs it's far above what came in from outside.
- Bank account rows are often moves between accounts: HCB Sweeps sweeps tens of millions in and out, and HQ moves funds between banks. Transfers paired with another public org (`counterparty_org_id`) net to zero, but unpaired ones may come from private orgs. So there's no clean "money in" total; the page shows donations and invoices, and spending by type, instead.
- `linked_id` is the nested object's id on every typed row, not a transfer marker.
- A grant's `amount - balance` isn't what it spent: returned and expired grants drop to a zero balance. Spending comes from `card_grant_items`.

## Status (2026-12-06)

- Activity events and per-org records are stored. Org pages show cards, records that aren't on the ledger and recent activity; user pages show cards and activity; transaction pages show the matching records and the activity timeline. Records aren't in search yet.

## Status (2026-12-05)

- Subset crawl done: the full org list (7,312) plus 101 orgs, about 73k transactions, ~1,100 requests. HQ's 26,210 match `x-total` exactly.
- Search, org pages and user pages work against it; eight sample queries match hand-written SQL counts.
- Every transaction has a page here (`/txn/<id>`), linking to the org's public HCB page and to HCB's own transaction page, which only org members can open.
- The full backfill is running through the worker; `/status` shows progress.

## Later

- HQ's `x-total` rarely holds still across a 263-page crawl, so its full crawls may rarely mark removed rows. Revisit after the backfill.
- Manual `crawl` commands use their own rate limiter, so running one alongside the worker can push past HCB's limit.
- Hosting with one egress IP.
- Search over records and activity (filters like `card:` or `status:canceled`).
- Link previews for Slack, which now shows a small, nearly square thumbnail for anything without a video. Steps: og/twitter text tags and a favicon on every page, with `twitter:card=summary` and the key numbers in `og:description`. Then square PNGs (~600×600) for orgs, transactions, users and card grants: one big number, the name small below, wide margins so cropping is safe. Build them as hand-written SVG turned into PNG with `@resvg/resvg-js` and a bundled TTF, cached briefly. Needs a public host first, since Slack fetches the page itself.
