<script lang="ts">
	/**
	 * Text with the search's terms marked (US-M05): what `highlightSegments`
	 * cuts, as plain text and `<mark>` runs. Text only, never HTML, like every
	 * other place a subject or snippet is rendered.
	 *
	 * The mark is an ochre wash under the text's own colour (ochre is the
	 * chart's legend colour; ember stays for unread and actions), so a read
	 * row's muted text stays muted and an unread row's stays bright.
	 */
	import { highlightSegments } from '$lib/inbox/search';

	let { text, terms }: { text: string; terms: readonly string[] } = $props();

	const segments = $derived(terms.length === 0 ? [] : highlightSegments(text, terms));
</script>

{#if segments.length === 0}{text}{:else}{#each segments as segment, i (i)}{#if segment.match}<mark
				>{segment.text}</mark
			>{:else}{segment.text}{/if}{/each}{/if}

<style>
	mark {
		color: inherit;
		background-color: color-mix(in srgb, var(--color-accent-secondary) 24%, transparent);
		text-decoration: underline 1px var(--color-accent-secondary);
		text-underline-offset: 3px;
	}
</style>
