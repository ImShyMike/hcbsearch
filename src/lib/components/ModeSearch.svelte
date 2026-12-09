<script lang="ts">
	import type { ModeResult } from '#lib/server/modes.ts';
	import Pager from './Pager.svelte';
	import { SEARCH_MODES, modeHref } from '#lib/search/modes.ts';
	import { categoryLabel, count, money, toneClass } from '#lib/format.ts';
	import { isPlainText } from '#lib/search/query.ts';
	import Avatar from './Avatar.svelte';
	import OrgFlags from './OrgFlags.svelte';
	import LocalTime from './LocalTime.svelte';
	import SyntaxHelp from './SyntaxHelp.svelte';
	import SearchSuggest from './SearchSuggest.svelte';
	import RecordTable from './RecordTable.svelte';
	import FeedTable from './FeedTable.svelte';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';

	let { result }: { result: ModeResult } = $props();
	const NOUNS = {
		orgs: ['organization', 'organizations'],
		users: ['user', 'users'],
		cards: ['card', 'cards'],
		grants: ['card grant', 'card grants'],
		records: ['record', 'records'],
		activity: ['event', 'events']
	};
	const noun = $derived(NOUNS[result.mode]);
</script>

<form method="GET" action="/" class="searchbar">
	<input type="hidden" name="mode" value={result.mode} />
	<SearchSuggest value={result.q} placeholder={SEARCH_MODES[result.mode].placeholder} mode={result.mode} typeToSearch />
	<button type="submit" class="button">Search</button>
</form>
<SyntaxHelp mode={result.mode} />

{#if result.errors.length}
	<div class="notice">
		{#each result.errors as e}<p><TriangleAlert />{e}. This filter was ignored.</p>{/each}
	</div>
{/if}

<p class="summary"><strong>{count(result.total)}</strong> {result.total === 1 ? noun[0] : noun[1]}</p>

{#if result.rows.length && result.mode === 'records'}
	<RecordTable rows={result.rows} showOrg />
{:else if result.rows.length && result.mode === 'activity'}
	<FeedTable rows={result.rows} />
{/if}

{#if result.rows.length && result.mode !== 'records' && result.mode !== 'activity'}
	<div class="scroll">
	<table>
		{#if result.mode === 'orgs'}
			<thead><tr><th>Name</th><th>Category</th><th>Country</th><th class="num">Transactions</th><th class="num">Balance</th></tr></thead>
			<tbody>
				{#each result.rows as o ((o.private ? 'p:' : '') + o.slug)}
					<tr>
						<td>
							<a href={o.private ? `/private/${o.slug}` : `/org/${o.slug}`}><Avatar src={o.logo} name={o.name} kind="org" label={o.name} /></a><OrgFlags
								frozen={o.frozen}
								listed={o.listed}
								demo={o.demo}
								private={o.private}
							/>
						</td>
						<td class="muted">{o.category ? categoryLabel(o.category) : ''}</td>
						<td class="muted">{o.country ?? ''}</td>
						<td class="num muted">{o.txns !== null ? count(o.txns) : ''}</td>
						<td class="num">{o.balance !== null ? money(o.balance) : ''}</td>
					</tr>
				{/each}
			</tbody>
		{:else if result.mode === 'users'}
			<thead><tr><th>Name</th><th>Organizations</th><th class="num">Transactions</th><th class="num">Spent</th></tr></thead>
			<tbody>
				{#each result.rows as u (u.id)}
					<tr>
						<td><a href="/user/{u.id}"><Avatar src={u.photo} name={u.name} kind="user" label={u.name ?? u.id} /></a></td>
						<td class="muted">{u.orgs.join(', ')}{#if u.org_count > u.orgs.length}{` and ${count(u.org_count - u.orgs.length)} more`}{/if}</td>
						<td class="num muted">{count(u.txns)}</td>
						<td class="num">{money(u.spent)}</td>
					</tr>
				{/each}
			</tbody>
		{:else if result.mode === 'cards'}
			<thead><tr><th>Card</th><th>Owner</th><th>Organization</th><th>Issued</th><th class="num">Spent</th></tr></thead>
			<tbody>
				{#each result.rows as c (c.id)}
					<tr class={toneClass(c.status, 'card')}>
						<td>
							<a href="/card/{c.id}">{c.name || (c.type ? `${c.type.charAt(0).toUpperCase()}${c.type.slice(1)} card` : 'Card')}</a>
							<div class="meta">{[c.name && c.type, c.status].filter(Boolean).join(', ')}</div>
						</td>
						<td>{#if c.user_id}<a href="/user/{c.user_id}"><Avatar src={c.user_photo} name={c.user_name} kind="user" label={c.user_name ?? c.user_id} /></a>{:else}{c.user_name ?? ''}{/if}</td>
						<td><a href="/org/{c.org_slug}">{c.org_name}</a></td>
						<td class="muted">{#if c.issued_at}<LocalTime at={c.issued_at} withDate />{/if}</td>
						<td class="num">{money(c.spent)}</td>
					</tr>
				{/each}
			</tbody>
		{:else if result.mode === 'grants'}
			<thead><tr><th>Grant</th><th>Organization</th><th>Created</th><th class="num">Amount</th><th class="num">Left</th></tr></thead>
			<tbody>
				{#each result.rows as g (g.id)}
					<tr class={toneClass(g.status, 'grant')}>
						<td>
							<a href="/grant/{g.id}">{g.purpose || 'Card grant'}</a>
							<div class="meta">{[g.recipient && !g.purpose?.includes(g.recipient) && `to ${g.recipient}`, g.status].filter(Boolean).join(', ')}</div>
						</td>
						<td><a href="/org/{g.org_slug}">{g.org_name}</a></td>
						<td class="muted"><LocalTime at={g.created_at} withDate /></td>
						<td class="num">{money(g.amount)}</td>
						<td class="num">{money(g.balance)}</td>
					</tr>
				{/each}
			</tbody>
		{/if}
	</table>
	</div>
{/if}

{#if result.rows.length}
	{#if result.pages > 1}
		<Pager page={result.page} pages={result.pages} href={(page) => modeHref(result.mode, result.q, page)} />
	{/if}
{:else}
	<div class="empty">
		<p>No {noun[1]} match.</p>
		{#if isPlainText(result.q)}<p><a href={modeHref('transactions', result.q)}>Search transactions for “{result.q}”</a></p>{/if}
	</div>
{/if}

<style>
	.notice {
		margin: 0.75rem 0 0;
	}
	.notice p {
		margin: 0;
	}
	.summary {
		margin: 1rem 0 0.75rem;
	}
	.summary strong {
		font-size: var(--fs-lg);
		font-variant-numeric: tabular-nums;
	}
	td:first-child a {
		font-weight: 600;
	}
	.empty p {
		margin: 0 0 0.5rem;
	}
</style>
