<script lang="ts">
	// Fines paid to the Fines org and what came back of each. A row opens to the deleted projects Otter matched.
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { count, date, money } from '#lib/format.ts';
	import type { LedgerFine } from '#lib/server/fines.ts';

	let { fines, showOrg = true }: { fines: LedgerFine[]; showOrg?: boolean } = $props();
	let opened = $state<Record<string, boolean>>({});

	const STATE = { open: 'Open', partly: 'Partly back', resolved: 'Resolved' } as const;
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
</script>

<div class="scroll">
	<table class="fines">
		<thead>
			<tr>
				<th>Date</th>
				{#if showOrg}<th>Program</th>{/if}
				<th class="num">Fine</th>
				<th class="num">Back</th>
				<th>Status</th>
				<th class="num">Deleted projects</th>
			</tr>
		</thead>
		<tbody>
			{#each fines as f (f.txn_id)}
				{@const shown = opened[f.txn_id] ?? false}
				<tr class:done={f.state === 'resolved'}>
					<td class="date"><a href="/txn/{f.txn_id}">{date(f.date)}</a></td>
					{#if showOrg}
						<td>{#if f.org_slug}<a href="/org/{f.org_slug}?tab=fines">{f.org_name}</a>{:else}{f.org_name}{/if}</td>
					{/if}
					<td class="num">{money(f.amount_cents)}</td>
					<td class="num">
						{#if f.back_cents}
							{#each f.back_txns as b, i (b.txn_id + i)}{#if i}, {/if}<a href="/txn/{b.txn_id}" title="Sent back {date(b.date)}">{money(b.amount_cents)}</a>{/each}
						{:else}<span class="muted">—</span>{/if}
					</td>
					<td><span class="state {f.state}">{STATE[f.state]}</span></td>
					<td class="num">
						{#if f.projects.length}
							<button type="button" class="expand" aria-expanded={shown} onclick={() => (opened[f.txn_id] = !shown)}>
								{count(f.projects.length)}<ChevronRight size={14} />
							</button>
						{:else}<span class="muted">—</span>{/if}
					</td>
				</tr>
				{#if shown}
					<tr class="items">
						<td colspan={showOrg ? 6 : 5}>
							<table class="deleted">
								<tbody>
									{#each f.projects as p (p.id)}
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
											<td class="num">{p.true_hours ?? ''}h</td>
											<td>{flag(p.country_code)} {p.country_code ?? ''}</td>
											<td class="date">{unixDay(p.approved_at)}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</td>
					</tr>
				{/if}
			{/each}
		</tbody>
	</table>
</div>

<style>
	.state {
		display: inline-block;
		padding: 0.05em 0.45em;
		border-radius: 4px;
		font-size: var(--fs-xs);
		font-weight: 600;
		white-space: nowrap;
	}
	.state.open {
		background: color-mix(in srgb, #e5484d 18%, transparent);
		color: #e5484d;
	}
	.state.partly {
		background: color-mix(in srgb, #f5a623 20%, transparent);
		color: #c98600;
	}
	.state.resolved {
		background: color-mix(in srgb, #30a46c 18%, transparent);
		color: #30a46c;
	}
	tr.done > td:not(:has(.state)) {
		color: var(--muted);
	}
	.expand {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		padding: 0;
		border: 0;
		background: none;
		color: var(--accent-ink);
		font: inherit;
		cursor: pointer;
	}
	.expand :global(svg) {
		transition: transform 0.15s;
	}
	.expand[aria-expanded='true'] :global(svg) {
		transform: rotate(90deg);
	}
	.items > td {
		padding: 0 0 0.5rem 1.25rem;
	}
	.deleted {
		font-size: var(--fs-sm);
	}
	.deleted tr:last-child td {
		border-bottom: 0;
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
	.deleted .meta {
		margin-top: 0.15rem;
	}
</style>
