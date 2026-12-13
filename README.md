<h1 align="center">
    <a href="https://hcbsearch.shymike.dev">
        <img alt="HCB Search's logo" src="./static/icon-192.png" />
        <br/>HCB Search
    </a>
</h1>
<h3 align="center">Search, charts, insights and stats for HCB data</h3>

---

Advanced search for everything from organizations and transactions to users, cards and card grants. All the data comes from [HCB](https://hcb.hackclub.com) and it's [public API](https://hcb.hackclub.com/docs/api/v3).

<table>
  <tr>
    <td width="50%" align="center"><a href="https://hcbsearch.shymike.dev/"><img width="100%" alt="The home page with recent activity" src="./docs/screenshots/home.webp" /></a><br /><a href="https://hcbsearch.shymike.dev/"><b>Home</b></a></td>
    <td width="50%" align="center"><a href="https://hcbsearch.shymike.dev/?q=pizza"><img width="100%" alt="Search results for pizza" src="./docs/screenshots/search.webp" /></a><br /><a href="https://hcbsearch.shymike.dev/?q=pizza"><b>Search</b></a></td>
  </tr>
  <tr>
    <td width="50%" align="center"><a href="https://hcbsearch.shymike.dev/org/hq"><img width="100%" alt="Hack Club HQ's org page" src="./docs/screenshots/org.webp" /></a><br /><a href="https://hcbsearch.shymike.dev/org/hq"><b>Organizations</b></a></td>
    <td width="50%" align="center"><a href="https://hcbsearch.shymike.dev/org/hq?tab=charts&amp;flow=detailed&amp;big=1"><img width="100%" alt="Where Hack Club HQ's money comes from and goes, in detail" src="./docs/screenshots/flow.webp" /></a><br /><a href="https://hcbsearch.shymike.dev/org/hq?tab=charts&amp;flow=detailed&amp;big=1"><b>Money flow</b></a></td>
  </tr>
  <tr>
    <td width="50%" align="center"><a href="https://hcbsearch.shymike.dev/stats?tab=daily"><img width="100%" alt="Transactions and money per day on the stats page" src="./docs/screenshots/stats.webp" /></a><br /><a href="https://hcbsearch.shymike.dev/stats?tab=daily"><b>Stats</b></a></td>
    <td width="50%" align="center"><a href="https://hcbsearch.shymike.dev/transfers?big=1"><img width="100%" alt="Transfers between orgs" src="./docs/screenshots/transfers.webp" /></a><br /><a href="https://hcbsearch.shymike.dev/transfers?big=1"><b>Transfers</b></a></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><a href="https://hcbsearch.shymike.dev/charts/replay"><img width="100%" alt="The HCB replay feature" src="./docs/gifs/hcb-replay.gif" /></a><br /><a href="https://hcbsearch.shymike.dev/charts/replay"><b>Replay</b></a></td>
  </tr>
</table>

## Agentic?

Just add the MCP to your AI tool of choice:

```text
https://hcbsearch.shymike.dev/mcp
```

Instructions for a few popular options:

<details>
  <summary>Claude Code</summary>

  ```sh
  claude mcp add --transport http hcb-search https://hcbsearch.shymike.dev/mcp
  ```
</details>

<details>
  <summary>Claude (web and desktop)</summary>

  Settings → Connectors → Add custom connector, then paste:

  ```sh
  https://hcbsearch.shymike.dev/mcp
  ```
</details>

<details>
  <summary>Codex</summary>

  ```sh
  codex mcp add hcb-search --url https://hcbsearch.shymike.dev/mcp
  ```
</details>

<details>
  <summary>Cursor</summary>

  In `~/.cursor/mcp.json`:

  ```json
  {
    "mcpServers": {
      "hcb-search": { "url": "https://hcbsearch.shymike.dev/mcp" }
    }
  }
  ```
</details>

<details>
  <summary>VS Code</summary>

  ```sh
  code --add-mcp '{"name":"hcb-search","type":"http","url":"https://hcbsearch.shymike.dev/mcp"}'
  ```
</details>

<details>
  <summary>Gemini CLI</summary>

  In `~/.gemini/settings.json`:

  ```json
  {
    "mcpServers": {
      "hcb-search": { "httpUrl": "https://hcbsearch.shymike.dev/mcp" }
    }
  }
  ```
</details>

<details>
  <summary>Windsurf</summary>

  In `~/.codeium/windsurf/mcp_config.json`:

  ```json
  {
    "mcpServers": {
      "hcb-search": { "serverUrl": "https://hcbsearch.shymike.dev/mcp" }
    }
  }
  ```
</details>

## Local Setup

Needs Bun and Postgres with `pg_trgm`.

```sh
git clone https://github.com/ImShyMike/hcbsearch.git
cd hcbsearch
bun install
createdb hcbsearch
```

## Running

Needs Postgres to be running

```sh
bun run start                      # build, then serve the app and run the worker (again to restart)
bun run serve                      # the same, on the newest build there is
bun run dev                        # Vite dev server plus the worker
WORKER=0 bun run dev               # web app only
```

### With Docker

```sh
docker compose up -d               # spins up the app with its own Postgres
```

It should then be available at [http://localhost:3000](http://localhost:3000)

### One-off jobs

```sh
bun run crawl txns hq some-org     # full crawl of specific orgs now
bun run crawl objects some-org     # their cards, invoices, transfers...
bun run crawl check                # stored rows vs each org's x-total
bun run crawl discover             # look for unlisted orgs
bun run crawl link                 # pair transfers
```

(avoid running these while running a backfill to avoid ratelimits)

## Enviroment variables

|Variable|Default|What?|
|-|-|-|
|`ORIGIN`|[http://localhost:3000](http://localhost:3000)|The address people reach the site at|
|`DATABASE_URL`|hcbsearch|Postgres database url|
|`HCB_MAX_REQUESTS`|850|Max requests to HCB per 5 minutes (HCB's max: 1,000)|
|`HCB_CONCURRENCY`|8|Max in-flight requests|
|`WORKER_JOBS`|3|Org crawls the worker runs at once|
|`DISCOVER_TRANSFERS`|60|Transfers looked up per run (every 10 minutes) to find unlisted orgs|
|`ACTIVITY_PAGES`|30|Max activity feed pages read per run|
|`ACTIVITY_CONCURRENCY`|4|Max in-flight requests for activity feed fetching|
|`ACTIVITY_PER_PAGE`|50|Events per activity feed page|

## Checks

```sh
bun test
bun run check
```

## Thanks

- The [HCB API](https://hcb.hackclub.com/docs/api/v3) for being the primary data source
- Hack Club's [yellow_pages](https://github.com/hackclub/yellow_pages) for all the merchant icons
- [HCBScan](https://github.com/3kh0/hcbscan) by [Echo](https://github.com/3kh0) for the project inspiration
- [Luke](https://github.com/Luke-Oldenburg) for merging my [HCB bugfix PR](https://github.com/hackclub/hcb/pull/16331) in 3 minutes

## Disclaimer

HCB Search is not affiliated with [HCB](https://hcb.hackclub.com).
