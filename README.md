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
bun run start                      # build, then serve the app and run the worker
bun run serve                      # the same, on the build that's already there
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

### Restarting

SIGTERM or Ctrl+C stops the server cleanly. It stops taking connections and finishes open requests, for up to `SHUTDOWN_TIMEOUT` seconds (default 10). The worker puts the jobs it was running back in the queue, and then the process exits. A second signal quits right away.

A new `start` or `serve` can begin while the old one is still stopping: its worker waits for the old one to let go. A dev server's worker doesn't wait, so it never takes over from the real one.

To deploy a new version, build it in a fresh checkout, never in the folder a running server uses: pages load parts of the build as they're needed, and a rebuild replaces those files under the running server. Then stop the old server and `serve` the new one. `/_app/version.json` gives the commit of the build that's running, so you can check that a deploy is live.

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
