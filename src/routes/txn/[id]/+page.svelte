<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import LocalTime from '#lib/components/LocalTime.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import RecordTable from '#lib/components/RecordTable.svelte';
	import ActivityList from '#lib/components/ActivityList.svelte';
	import { date, hcbOrgUrl, hcbTxnUrl, merchantHref, money, signedMoney, typeLabel } from '#lib/format.ts';
	let { data } = $props();
	const t = $derived(data.txn);
	const fine = $derived(data.fine);
	const flag = (cc: string | null) =>
		cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '';
	const unixDay = (s: number | null) => (s ? date(new Date(s * 1000).toISOString().slice(0, 10)) : '');
	const shortUrl = (u: string) => {
		try {
			const url = new URL(u);
			return (url.host + url.pathname).replace(/^www\./, '').replace(/\/$/, '');
		} catch {
			return u;
		}
	};
	const typeName = $derived(typeLabel(t.type).replace(/^./, (c) => c.toUpperCase()));
	const figures = $derived([
		{ label: 'Amount', value: signedMoney(t.amount_cents), income: t.amount_cents > 0 },
		{ label: t.pending ? 'Date, pending' : 'Date', value: date(t.date) || 'Unknown' },
		{ label: 'Type', value: typeName }
	]);
</script>

<Meta title={t.memo || t.id} image="/og/txn/{t.id}" index={false} />

{#if t.deleted_at}
	<p class="notice">HCB no longer lists this transaction. It was last seen <LocalTime at={t.last_seen_at} withDate /> and marked removed <LocalTime at={t.deleted_at} withDate />.</p>
{/if}

{#if data.grant?.return_txn_id && data.grant.funding_txn_id === t.id}
	{@const g = data.grant}
	<p class="notice">
		This card grant was canceled. {money(g.return_cents ?? 0)} came back to {t.org_name}{#if g.return_date}{` on ${date(g.return_date)}`}{/if}
		in <a href="/txn/{g.return_txn_id}">{g.return_memo || 'a transfer'}</a>.
	</p>
{:else if data.grant?.return_txn_id === t.id}
	{@const g = data.grant}
	<p class="notice">
		This is what was left on a canceled card grant, coming back to {t.org_name}.
		{#if g.funding_txn_id}It was sent in <a href="/txn/{g.funding_txn_id}">{g.funding_memo || 'a transfer'}</a>{#if g.funding_cents !== null}{` for ${money(Math.abs(g.funding_cents))}`}{/if}.{/if}
	</p>
{/if}

{#if t.source === 'feed' && t.ledger_dup}
	<p class="notice">
		This is HCB's pending copy of a card transaction. The same transaction is also in {t.org_name}'s transactions, under a different ID.
	</p>
{:else if t.never_settled}
	<p class="notice">
		This card transaction never settled. It's still pending a month later and isn't in
		{data.grant ? "the card grant's spending" : `${t.org_name}'s transactions`}, so it was most likely declined. It isn't counted
		in any totals.
	</p>
{:else if t.source === 'feed' && data.grant}
	<p class="notice">
		This is spending from a card grant, copied from HCB's activity feed. It shows the transaction as it was then, so it may have settled for a
		different amount since.
	</p>
{:else if t.source === 'feed'}
	<p class="notice">
		This comes from HCB's activity feed and shows the transaction as it was then, so it may have settled for a different amount
		since. Most of these are spending from card grants, which HCB doesn't list publicly.
	</p>
{/if}

<PageHeader
	title={t.memo || '(no memo)'}
	crumbs={[
		{ href: '/?mode=orgs', label: 'Organizations' },
		{ href: `/org/${t.org_slug}`, label: t.org_name }
	]}
	{figures}
/>

<dl>
	{#if t.local_currency && t.local_currency !== 'USD' && t.local_amount_cents !== null}
		<dt>Local amount</dt>
		<dd>{(t.local_amount_cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} {t.local_currency}</dd>
	{/if}

	{#if t.occurred_at}
		<dt>Time</dt>
		<dd>
			<LocalTime at={t.occurred_at} withDate />
			<span class="muted">
				(your time zone, {t.time_source === 'activity' ? 'from the HCB activity feed' : `when the ${typeLabel(t.type)} was created`})
			</span>
		</dd>
	{/if}

	{#if t.status}
		<dt>Status</dt>
		<dd>{t.status.replace(/_/g, ' ')}</dd>
	{/if}

	<dt>Organization</dt>
	<dd>
		<a href="/org/{t.org_slug}">{t.org_name}</a>
		{#if !t.org_listed}<span class="muted">(not listed publicly)</span>{/if}
		<!-- Hidden rows aren't in the org's list, so there's nothing to show them among. -->
		{#if !t.deleted_at && !t.ledger_dup && !t.never_settled}
			<span class="muted">·</span> <a href="/org/{t.org_slug}?at={t.id}#t-{t.id}">Show in its transactions</a>
		{/if}
	</dd>

	{#if t.user_id}
		<dt>{t.type === 'check_deposit' ? 'Deposited by' : 'User'}</dt>
		<dd><a href="/user/{t.user_id}">{t.user_name ?? t.user_id}</a></dd>
	{/if}

	{#if t.anonymous}
		<dt>From</dt>
		<dd>Anonymous donor</dd>
	{:else if t.donor}
		<dt>From</dt>
		<dd>
			{#if t.counterparty_slug && t.amount_cents > 0}<a href="/org/{t.counterparty_slug}">{t.donor}</a>{:else}{t.donor}{/if}
		</dd>
	{/if}

	{#if t.private_slug && t.private_name}
		<dt>{t.amount_cents < 0 ? 'To' : 'From'}</dt>
		<dd><a href="/private/{t.private_slug}">{t.private_name}</a> <span class="muted">(transparency mode off)</span></dd>
	{/if}

	{#if t.beneficiary}
		<dt>To</dt>
		<dd>
			{#if t.counterparty_slug && t.amount_cents < 0}<a href="/org/{t.counterparty_slug}">{t.beneficiary}</a>{:else}{t.beneficiary}{/if}
		</dd>
	{/if}

	{#if data.other}
		<dt>Other side</dt>
		<dd><a href="/txn/{data.other.id}">{data.other.memo || data.other.id}</a> in {data.other.org_name}</dd>
	{/if}

	{#if data.grant}
		{@const g = data.grant}
		<dt>Card grant</dt>
		<dd>
			<a href="https://hcb.hackclub.com/grants/{g.id}/spending">{g.purpose || 'Card grant'}</a
			>{#if g.recipient && !g.purpose?.includes(g.recipient)}{` to ${g.recipient}`}{/if}:
			{money(g.amount_cents)}, {money(g.balance_cents)} left{#if g.status}, {g.status.toLowerCase()}{/if}.
			<a href="/grant/{g.id}">All its spending</a>
		</dd>
	{/if}

	{#if data.payment}
		{@const p = data.payment}
		<dt>Payment</dt>
		<dd>
			{[p.purpose && `For ${p.purpose}`, p.status?.toLowerCase()].filter(Boolean).join(', ')}
			<span class="muted">(created <LocalTime at={p.created_at} withDate />)</span>
		</dd>
	{/if}

	{#if data.merchant}
		<dt>Merchant</dt>
		<dd><a href={merchantHref(data.merchant)}>{data.merchant}</a></dd>
	{/if}

	{#if t.category_label}
		<dt>Category</dt>
		<dd><a href="/?q={encodeURIComponent(`category:${t.category_slug}`)}">{t.category_label}</a></dd>
	{/if}

	{#if t.tags.length}
		<dt>Tags</dt>
		<dd>{t.tags.join(', ')}</dd>
	{/if}

	<dt>Receipts</dt>
	<dd>{t.receipt_count}{#if t.receipts_missing}, missing{/if}</dd>

	<dt>Comments</dt>
	<dd>{t.comment_count}</dd>

	<dt>ID</dt>
	<dd><code>{t.id}</code>{#if t.card_id}, card <code>{t.card_id}</code>{/if}</dd>

	<dt>Seen here</dt>
	<dd>first <LocalTime at={t.first_seen_at} withDate />, last <LocalTime at={t.last_seen_at} withDate /></dd>
</dl>

{#if data.records.length}
	<h2>HCB records</h2>
	<RecordTable rows={data.records} showOrg />
{/if}

{#if data.activity.length}
	<h2>Activity</h2>
	<ActivityList rows={data.activity} show={['user']} />
{/if}

<p class="links">
	<a href={hcbOrgUrl(t.org_slug)} rel="noopener" target="_blank">{t.org_name} on HCB<ExternalLink class="after" size={13} /></a>
	· <a href={hcbTxnUrl(t.id)} rel="noopener" target="_blank">This transaction on HCB<ExternalLink class="after" size={13} /></a>
	<span class="muted">(organization members only)</span>
</p>

{#if fine?.projects.length}
	<section class="deleted">
		<h2>Deleted projects <span class="muted">{fine.projects.length}</span></h2>
		<p class="muted">
			{fine.ysws ?? 'This YSWS'} paid this fine for {fine.projects.length === 1 ? 'a project' : 'projects'} it approved that got deleted. Matched by
			<a href="https://otter.shymike.dev" rel="noopener" target="_blank">Otter</a>.
		</p>
		<div class="scroll">
			<table>
				<thead>
					<tr>
						<th>Project</th>
						<th>Code</th>
						<th>Demo</th>
						<th class="num">Hours</th>
						<th>Country</th>
						<th>Approved</th>
					</tr>
				</thead>
				<tbody>
					{#each fine.projects as p (p.id)}
						<tr>
							<td class="desc">
								<span class="text">{p.description?.trim() || 'No description'}</span>
								{#if p.display_name || p.github_username}<div class="meta muted">by {p.display_name ?? p.github_username}</div>{/if}
							</td>
							<td class="link">
								{#if p.code_url}<a href={p.code_url} rel="noopener nofollow" target="_blank">{shortUrl(p.code_url)}</a>{/if}
								{#if p.archived_repo}<div class="meta"><a href={p.archived_repo} rel="noopener nofollow" target="_blank">archive</a></div>{/if}
							</td>
							<td class="link">
								{#if p.demo_url}<a href={p.demo_url} rel="noopener nofollow" target="_blank">{shortUrl(p.demo_url)}</a>{/if}
								{#if p.archived_demo}<div class="meta"><a href={p.archived_demo} rel="noopener nofollow" target="_blank">archive</a></div>{/if}
							</td>
							<td class="num">{p.true_hours ?? ''}</td>
							<td>{flag(p.country_code)} {p.country_code ?? ''}</td>
							<td class="date">{unixDay(p.approved_at)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{:else if fine && fine.amount_cents < 0}
	<p class="muted deleted">A fine paid back to {fine.ysws ?? 'the YSWS'}, so no deleted projects.</p>
{:else if data.finesSide && fine}
	<p class="muted deleted">
		<a href="https://otter.shymike.dev" rel="noopener" target="_blank">Otter</a> hasn't matched this fine to any deleted projects.
	</p>
{/if}

<style>
	.notice {
		margin: 0 0 1rem;
	}
	dl {
		display: grid;
		grid-template-columns: 9rem 1fr;
		gap: 0.45rem 1rem;
		margin: 0;
		max-width: 48rem;
	}
	dt {
		color: var(--muted);
	}
	dd {
		margin: 0;
	}
	.links {
		margin-top: 1.5rem;
	}
	.deleted {
		margin-top: 2rem;
	}
	.deleted h2 .muted {
		font-weight: 400;
	}
	.deleted a:not(td a) {
		color: var(--accent-ink);
	}
	.deleted table {
		font-size: var(--fs-sm);
	}
	.deleted .desc {
		min-width: 14rem;
		max-width: 26rem;
	}
	.deleted .desc .text {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.deleted .link {
		max-width: 14rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.deleted td .meta {
		margin-top: 0.15rem;
	}
	@media (max-width: 720px) {
		dl {
			grid-template-columns: 1fr;
			gap: 0.1rem;
		}
		dd {
			margin-bottom: 0.6rem;
		}
	}
</style>
