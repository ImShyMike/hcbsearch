# HCB Search

Search every transaction from public Hack Club organizations on HCB, by memo, user, recipient, donor, amount, date, type, tag or organization.

A worker copies the data from HCB's public v3 API into Postgres, and a SvelteKit app searches that copy. See `PLAN.md` for the design and what's next.

## Setup

Needs Bun and Postgres with `pg_trgm`.

```sh
bun install
createdb hcbsearch
```

The app connects to `DATABASE_URL`, or to a local `hcbsearch` database over `/run/postgresql` when it's unset.

## Running

```sh
bun run start                      # build, then serve the app and run the worker (again to restart)
bun run serve                      # the same, on the newest build there is
PORT=8080 bun run start            # another port (default 3000, localhost only; set HOST to expose)
bun run dev                        # Vite dev server plus the worker
WORKER=0 bun run dev               # web app only
```

The worker keeps a job queue in Postgres, so stopping and starting it picks up where it left off. On its own it:

- refreshes the list of public orgs every hour and queues a full crawl for every org it hasn't crawled yet (the first run is the backfill)
- reads HCB's activity feed every minute and re-crawls recent pages of orgs that changed
- compares each org's transaction count with HCB's every ~6 hours (paused while the queue is busy)
- re-crawls the last 30 days of active orgs daily, to catch settled amounts and edited memos
- finds orgs that are public but not listed, through rows on other ledgers and transfer lookups
- pairs both sides of transfers
- stores every event from the activity feed, and goes back through its whole history once
- fetches each org's cards, invoices, transfers and other records weekly, once nothing else is queued

Progress is at `/status`. Only one worker runs at a time, even if `start` and `dev` are both open.

It stays under 850 requests per 5 minutes (HCB allows 1,000 per IP, so a browser on the same IP still has room). `HCB_MAX_REQUESTS`, `HCB_CONCURRENCY`, `WORKER_JOBS`, `DISCOVER_TRANSFERS`, `ACTIVITY_PAGES` and `ACTIVITY_CONCURRENCY` change the pace.

For one-off jobs, run these by hand. They have their own rate limit, so avoid them during the backfill:

```sh
bun run crawl txns hq some-org     # full crawl of specific orgs now
bun run crawl objects some-org     # their cards, invoices, transfers...
bun run crawl check                # stored rows vs each org's x-total
bun run crawl discover             # look for unlisted orgs
bun run crawl link                 # pair transfers
```

## Checks

```sh
bun test
bun run check
```
