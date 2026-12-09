# HCB Search Explorer: plan

## To do

- Hosting on a public address with one egress IP. Link previews are built, but Slack fetches the page itself, so they only work once the site is public.
- Search over records and activity. Records that never became a transaction (rejected payments, canceled transfers, unpaid invoices...) and activity feed events show on org, user and transaction pages, but search can't find them.
- HTML pages seen but not crawled yet: team roles, contractors, donor leaderboards (donations already name donors).

## Revisit

- HQ's `x-total` rarely holds still across its ~263-page crawl, so its full crawls may rarely mark removed rows.
