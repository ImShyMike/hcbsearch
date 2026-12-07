<script lang="ts" module>
	import type { Subject } from '#lib/server/subject.ts';

	export function subjectTitle(subject: Subject) {
		if (subject.kind === 'grant') return subject.purpose || 'Card grant';
		return subject.name || (subject.user_name ? `${subject.user_name}'s card` : 'Card');
	}
</script>

<script lang="ts">
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import PageHeader from './PageHeader.svelte';
	import LocalTime from './LocalTime.svelte';
	import { money } from '#lib/format.ts';

	let { subject }: { subject: Subject } = $props();

	const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
	// HCB calls canceled grants "Returned".
	const grantStatus = (s: string | null) => (s === 'Returned' ? 'Returned (canceled)' : (s ?? 'Unknown'));

	const crumbs = $derived(
		subject.org_slug
			? [
					{ href: `/org/${subject.org_slug}`, label: subject.org_name ?? subject.org_slug },
					subject.kind === 'grant'
						? { href: `/org/${subject.org_slug}?tab=grants`, label: 'Card grants' }
						: { href: `/org/${subject.org_slug}?tab=cards`, label: 'Cards' }
				]
			: []
	);

	const figures = $derived.by(() => {
		if (subject.kind === 'card') {
			return [
				{ label: 'Status', value: subject.status ? capital(subject.status) : 'Unknown' },
				{ label: 'Spent', value: money(subject.spent) }
			];
		}
		const g = subject;
		return [
			{ label: 'Status', value: grantStatus(g.status) },
			{ label: 'Given', value: money(g.amount) },
			// Only known once the grant's spending page has been read.
			g.spending_fetched && { label: 'Spent', value: money(g.amount - g.back - g.balance) },
			g.back > 0 && { label: 'Came back', value: money(g.back) },
			{ label: 'Left', value: money(g.balance) }
		].filter((f) => f !== false);
	});
</script>

{#if subject.kind === 'grant'}
	<PageHeader title={subjectTitle(subject)} {crumbs} image={subject.user_photo ?? subject.recipient_photo} round {figures}>
		{#snippet facts()}
			{#if subject.user_id}To <a href="/user/{subject.user_id}">{subject.user_name ?? subject.recipient ?? subject.user_id}</a> ·
			{:else if subject.recipient}To {subject.recipient} ·
			{/if}
			Created <LocalTime at={subject.created_at} withDate /> ·
			<a href="https://hcb.hackclub.com/grants/{subject.id}/spending" rel="noopener" target="_blank">View on HCB<ExternalLink class="after" size={13} /></a>
		{/snippet}
	</PageHeader>
{:else}
	<PageHeader title={subjectTitle(subject)} {crumbs} image={subject.user_photo} round {figures}>
		{#snippet facts()}
			{#if subject.type}{capital(subject.type)} card ·{/if}
			{#if subject.user_id}Belongs to <a href="/user/{subject.user_id}">{subject.user_name ?? subject.user_id}</a> ·
			{:else if subject.user_name}Belongs to {subject.user_name} ·
			{/if}
			{#if subject.issued_at}Issued <LocalTime at={subject.issued_at} withDate />{/if}
			{#if subject.grant_id} · <a href="/?q={encodeURIComponent(`grant:${subject.grant_id}`)}">Its card grant</a>{/if}
		{/snippet}
	</PageHeader>
{/if}
