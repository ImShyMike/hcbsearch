# HCB Search Explorer: plan

Refined from `HCB Search Explorer rough plan.md` on 2026-12-05, after checking HCB's source (`app/api/api/v3.rb` and `app/api/api/entities/*`, commit 2b7a25573) and a handful of live API calls.

## Decisions so far

- This round is phase 1 only: a one-time snapshot crawl and the search UI. Sync loops come next.
- The first crawl is a subset: the full org list plus about 100 orgs (HQ, some big ones, a random spread of small ones). The full backfill waits until search feels right.
- Search is HCB-wide by default, including `user:`. Filters narrow it down. The "ask the HCB team before launch" gate still stands.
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
- Anonymous donations already come back as `"Anonymous"` (`Donation#name`). The crawler still drops the donor name and avatar from both the column and `raw` when `anonymous` is true.
- Transfers nested in a transaction listing never show `source_organization` (the entity hides it under `Transaction`), and the standalone transfer endpoint would cost one request per transfer. Instead, both sides of a transfer share the linked `xfr_` id, so `crawl link` pairs them locally: the incoming side gets the sender as donor, the outgoing side gets the receiver as beneficiary, and both get `counterparty_org_id`. Only crawled orgs can be paired; unlisted orgs are never followed.
- Users have no endpoint. The `users` table is built from transaction users and org member lists (`users` on each org).
- Transaction IDs are HcbCode public IDs (`txn_...`), shared between a pending and a settled row, so a settled card charge upserts over its pending one. HCB's web page for a transaction is `/hcb/<id without txn_>`, and it redirects signed-out visitors to the login page, even for public orgs.
- A row on one org's ledger can name a different, unlisted org in `organization.id` (seen: a bank deposit on south-philly-community-fridge belonging to `org_5GuNQL`). Rows are stored under the ledger they were crawled from, and `raw` keeps the original.
- The listing can repeat an id across pages (flavortown: 4,206 rows fetched, 4,205 distinct, `x-total` 4,206). Both copies were identical and settled, one at the very top of page 1 where pending rows go, so it's most likely a stale pending entry rendered through its settled HcbCode. Nothing is lost; gate 1 counts repeats toward `x-total`.

Ordering and engines:

- The default engine builds `pending + settled` for the whole org in memory, then pages through it. That's why big orgs are slow (HQ pages take a few seconds each). Pages can shift while an org is being crawled, so the crawler upserts on `id` and re-reads `x-total` after each org.
- A second engine (`Models::LedgerTransaction`) is picked by a request header (`ENV_KEY` in `ledger_transaction.rb`). The crawler never sends it, and every row records `engine = 'default'`, so rows from the other engine can be told apart if that changes.

## Schema

- `orgs`: id, slug, name, category, website, logo, transparent, demo_mode, frozen, balance and raised fields, created_at, `txn_total` (last `x-total`), `txn_crawled_at`, raw, first/last_seen_at, stale.
- `users`: id, full_name, photo, admin, auditor, first/last_seen_at.
- `org_members`: org_id, user_id.
- `transactions`: id, org_id, date, amount_cents, memo, type, pending, user_id, user_name, beneficiary, donor, source_org_id, card_id, status, tags (text[]), receipt_count, receipts_missing, comment_count, local_currency, local_amount_cents, engine, raw, first/last_seen_at, plus a generated `search_text` (memo, user, beneficiary, donor) with a trigram index. Migration 002 renamed `source_org_id` to `counterparty_org_id` and added `linked_id` (the linked object's id, e.g. `xfr_...`).

## Crawler (phase 1)

- `crawl orgs`: all 74 org list pages, upsert orgs, users and members.
- `crawl txns --orgs a,b,c` or `--sample N`: page through each org's transactions, upsert, then record `x-total`.
- `crawl link`: pairs transfer sides between crawled orgs (runs after `txns` and `subset` too).
- `crawl check`: gate 1, compares stored rows per org to `txn_total`, reports repeated ids separately, and lists orgs whose last crawl failed.
- Rate limit: a sliding-window limiter at 600 requests per 5 minutes (60% of HCB's limit, since the IP is shared with a browser), up to 6 requests in flight, and backoff on 429. Generic User-Agent.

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
| `tag:` | tag label |
| `after:` / `before:` / `on:` | date, inclusive; `2026-11` and `2026` work too |
| `-filter:value` | negates any filter |

Quotes group words: `user:"zach latta"`. Results show totals for the current query, facets (org, type, user, month) and link each row to HCB plus the org and user pages here. The query lives in the URL.

## Status (2026-12-05)

- Subset crawl done: the full org list (7,312) plus 101 orgs, about 73k transactions, ~1,100 requests. HQ's 26,210 match `x-total` exactly.
- Search, org pages and user pages work against it; eight sample queries match hand-written SQL counts.
- Row links go to HCB's transaction page, which needs an HCB sign-in.

## Later

- Sync loops from the rough plan (hot, count check, nightly rescan, org list). The hot loop assumed the first pages hold the newest rows; with pending rows listed first, that holds for new activity but needs checking for settled edits.
- Full backfill (~9,150 requests).
- Privacy check with the HCB team before anything goes public.
- Hosting with one egress IP.
