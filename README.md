# HCB Search

Search every transaction from public Hack Club organizations on HCB, by memo, user, recipient, donor, amount, date, type, tag or organization.

A crawler copies HCB's public v3 API into Postgres, and a SvelteKit app searches Postgres. See `PLAN.md` for the design and what's next.

## Setup

Needs Bun and Postgres with `pg_trgm`.

```sh
bun install
createdb hcbsearch
bun run migrate
```

The app connects to `DATABASE_URL`, or to a local `hcbsearch` database over `/run/postgresql` when it's unset.

## Crawling

```sh
bun run crawl orgs                 # all public orgs, their members (74 requests)
bun run crawl subset               # HQ, the biggest orgs and a random spread, ~1,400 requests
bun run crawl txns hq some-org     # specific orgs
bun run crawl link                 # pair both sides of transfers between crawled orgs
bun run crawl check                # stored rows vs each org's x-total
```

The crawler stays under 600 requests per 5 minutes (HCB allows 1,000 per IP). Set `HCB_MAX_REQUESTS` and `HCB_CONCURRENCY` to change that.

## Web app

```sh
bun run dev
```

Search syntax is listed under "Search syntax" below the search box.

## Checks

```sh
bun test
bun run check
```
