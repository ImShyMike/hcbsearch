<script lang="ts">
	import { typeIcon } from '#lib/icons.ts';
	import Info from '@lucide/svelte/icons/info';
	import Building from '@lucide/svelte/icons/building';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Clock from '@lucide/svelte/icons/clock';
	import User from '@lucide/svelte/icons/user';
	import ArrowDownLeft from '@lucide/svelte/icons/arrow-down-left';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
	import Gift from '@lucide/svelte/icons/gift';
	import Banknote from '@lucide/svelte/icons/banknote';
	import Tag from '@lucide/svelte/icons/tag';
	import Tags from '@lucide/svelte/icons/tags';
	import Receipt from '@lucide/svelte/icons/receipt';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import Hash from '@lucide/svelte/icons/hash';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import FileText from '@lucide/svelte/icons/file-text';
	import Activity from '@lucide/svelte/icons/activity';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import LocalTime from '#lib/components/LocalTime.svelte';
	import RecordTable from '#lib/components/RecordTable.svelte';
	import ActivityList from '#lib/components/ActivityList.svelte';
	import { date, hcbOrgUrl, hcbTxnUrl, money, signedMoney, typeLabel } from '#lib/format.ts';
	let { data } = $props();
	const t = $derived(data.txn);
	const TypeIcon = $derived(typeIcon(t.type));
	const when = (d: Date) => new Date(d).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
</script>

<svelte:head><title>{t.memo || t.id} · HCB Search</title></svelte:head>

{#if t.deleted_at}
	<p class="removed"><Info />HCB no longer lists this transaction. It was last seen {when(t.last_seen_at)} and marked removed {when(t.deleted_at)}.</p>
{/if}

{#if t.source === 'feed' && t.ledger_dup}
	<p class="removed"><Info />
		This is HCB's pending copy of a card swipe. The card is on {t.org_name}'s public ledger, so the swipe is listed there too,
		under a different ID.
	</p>
{:else if t.source === 'feed' && data.grant}
	<p class="removed"><Info />
		This is card grant spending, so it isn't on {t.org_name}'s public ledger. It comes from HCB's activity feed and shows the
		swipe as it was then, so it may have settled for a different amount since.
	</p>
{:else if t.source === 'feed'}
	<p class="removed"><Info />
		This isn't on {t.org_name}'s public ledger. It comes from HCB's activity feed and shows the transaction as it was then,
		so it may have settled for a different amount since. Most of these are card grant spending: grants have their own ledger, which isn't public.
	</p>
{/if}

<p class="crumb"><Building /><a href="/org/{t.org_slug}">{t.org_name}</a></p>
<h1>{t.memo || '(no memo)'}</h1>
<p class="amount" class:income={t.amount_cents > 0}>
	{signedMoney(t.amount_cents)}
	{#if t.local_currency && t.local_currency !== 'USD' && t.local_amount_cents !== null}
		<span class="local">({(t.local_amount_cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} {t.local_currency})</span>
	{/if}
</p>

<dl>
	<dt><Calendar />Date</dt>
	<dd>{date(t.date)}{#if t.pending}, pending{/if}</dd>

	{#if t.occurred_at}
		<dt><Clock />Time</dt>
		<dd>
			<LocalTime at={t.occurred_at} withDate />
			<span class="muted">
				(your time zone, {t.time_source === 'activity' ? 'from the HCB activity feed' : `when the ${typeLabel(t.type)} was created`})
			</span>
		</dd>
	{/if}

	<dt><TypeIcon />Type</dt>
	<dd>{typeLabel(t.type)}{#if t.status}, {t.status.replace(/_/g, ' ')}{/if}</dd>

	<dt><Building />Organization</dt>
	<dd>
		<a href="/org/{t.org_slug}">{t.org_name}</a>
		{#if !t.org_listed}<span class="muted">(not listed publicly)</span>{/if}
	</dd>

	{#if t.user_id}
		<dt><User />User</dt>
		<dd><a href="/user/{t.user_id}">{t.user_name ?? t.user_id}</a></dd>
	{/if}

	{#if t.anonymous}
		<dt><ArrowDownLeft />From</dt>
		<dd>Anonymous donor</dd>
	{:else if t.donor}
		<dt><ArrowDownLeft />From</dt>
		<dd>
			{#if t.counterparty_slug && t.amount_cents > 0}<a href="/org/{t.counterparty_slug}">{t.donor}</a>{:else}{t.donor}{/if}
		</dd>
	{/if}

	{#if t.beneficiary}
		<dt><ArrowUpRight />To</dt>
		<dd>
			{#if t.counterparty_slug && t.amount_cents < 0}<a href="/org/{t.counterparty_slug}">{t.beneficiary}</a>{:else}{t.beneficiary}{/if}
		</dd>
	{/if}

	{#if data.other}
		<dt><ArrowLeftRight />Other side</dt>
		<dd><a href="/txn/{data.other.id}">{data.other.memo || data.other.id}</a> in {data.other.org_name}</dd>
	{/if}

	{#if data.grant}
		{@const g = data.grant}
		<dt><Gift />Card grant</dt>
		<dd>
			<a href="https://hcb.hackclub.com/grants/{g.id}/spending">{g.purpose || 'Card grant'}</a
			>{#if g.recipient && !g.purpose?.includes(g.recipient)}{` to ${g.recipient}`}{/if}:
			{money(g.amount_cents)}, {money(g.balance_cents)} left{#if g.status}, {g.status.toLowerCase()}{/if}.
			<a href="/?q={encodeURIComponent(`grant:${g.id}`)}">All its spending</a>
		</dd>
	{/if}

	{#if data.payment}
		{@const p = data.payment}
		<dt><Banknote />Payment</dt>
		<dd>
			{[p.purpose && `For ${p.purpose}`, p.status?.toLowerCase()].filter(Boolean).join(', ')}
			<span class="muted">(created <LocalTime at={p.created_at} withDate />)</span>
		</dd>
	{/if}

	{#if t.category_label}
		<dt><Tag />Category</dt>
		<dd><a href="/?q={encodeURIComponent(`category:${t.category_slug}`)}">{t.category_label}</a></dd>
	{/if}

	{#if t.tags.length}
		<dt><Tags />Tags</dt>
		<dd>{t.tags.join(', ')}</dd>
	{/if}

	<dt><Receipt />Receipts</dt>
	<dd>{t.receipt_count}{#if t.receipts_missing}, missing{/if}</dd>

	<dt><MessageSquare />Comments</dt>
	<dd>{t.comment_count}</dd>

	<dt><Hash />ID</dt>
	<dd><code>{t.id}</code>{#if t.card_id}, card <code>{t.card_id}</code>{/if}</dd>

	<dt><RefreshCw />Crawled</dt>
	<dd>first {when(t.first_seen_at)}, last {when(t.last_seen_at)}</dd>
</dl>

{#if data.records.length}
	<h2><FileText />HCB records</h2>
	<RecordTable rows={data.records} showOrg />
{/if}

{#if data.activity.length}
	<h2><Activity />Activity</h2>
	<ActivityList rows={data.activity} show={['user']} />
{/if}

<p class="links">
	<a href={hcbOrgUrl(t.org_slug)} rel="noopener" target="_blank">{t.org_name} on HCB<ExternalLink class="after" size={13} /></a>
	· <a href={hcbTxnUrl(t.id)} rel="noopener" target="_blank">This transaction on HCB<ExternalLink class="after" size={13} /></a>
	<span class="muted">(organization members only)</span>
</p>

<style>
	.removed {
		margin: 0 0 1rem;
		padding: 0.5rem 0.75rem;
		background: #fff8e1;
		border: 1px solid #ecd58a;
		border-radius: 6px;
	}
	.crumb {
		margin: 0;
		color: var(--muted);
	}
	h1 {
		margin: 0.2rem 0 0;
		font-size: 1.5rem;
	}
	.amount {
		margin: 0.2rem 0 1.25rem;
		font-size: 1.25rem;
		font-variant-numeric: tabular-nums;
	}
	.income {
		color: var(--green);
	}
	.local {
		color: var(--muted);
		font-size: 1rem;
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
	.muted {
		color: var(--muted);
	}
	.links {
		margin-top: 1.5rem;
	}
	h2 {
		font-size: 1rem;
		margin: 1.5rem 0 0;
	}
</style>
