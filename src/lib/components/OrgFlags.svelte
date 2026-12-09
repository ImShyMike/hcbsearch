<script lang="ts">
	// An org's states as small icons after its name. Hovering one shows what it means; screen readers read the label.
	import Snowflake from '@lucide/svelte/icons/snowflake';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import Lock from '@lucide/svelte/icons/lock';
	import FlaskConical from '@lucide/svelte/icons/flask-conical';

	let { frozen = false, listed = true, demo = false, private: priv = false }: { frozen?: boolean; listed?: boolean; demo?: boolean; private?: boolean } =
		$props();

	// Demo accounts are never in HCB's directory, so they don't also say unlisted.
	const flags = $derived(
		[
			priv && { icon: Lock, text: 'Transparency mode off' },
			frozen && { icon: Snowflake, text: 'Frozen', ink: 'ink-ice' },
			demo && { icon: FlaskConical, text: 'Demo account', ink: 'ink-wait' },
			!priv && !demo && !listed && { icon: EyeOff, text: 'Unlisted' }
		].filter((f) => !!f)
	);
</script>

{#each flags as f (f.text)}
	<span class="flag {f.ink ?? 'muted'}" role="img" aria-label={f.text}><f.icon aria-hidden="true" /><span class="tip" aria-hidden="true">{f.text}</span></span>
{/each}

<style>
	.flag {
		position: relative;
		display: inline-flex;
		margin-left: 0.3rem;
		vertical-align: -0.1em;
		cursor: default;
	}
	.flag :global(svg) {
		width: 1.05em;
		height: 1.05em;
		stroke-width: 2.5;
		/* The flag's own color, over the muted one every icon gets. */
		color: inherit;
	}
	/* Beside the icon rather than above it, so a table's scrolling box can't cut it off. */
	.tip {
		position: absolute;
		left: calc(100% + 6px);
		top: 50%;
		transform: translateY(-50%);
		padding: 0.2rem 0.45rem;
		border: 1px solid var(--border-strong);
		border-radius: 4px;
		background: var(--surface);
		color: var(--text);
		font-size: var(--fs-xs);
		font-weight: 400;
		white-space: nowrap;
		pointer-events: none;
		z-index: 2;
		visibility: hidden;
	}
	.flag:hover .tip {
		visibility: visible;
	}
</style>
