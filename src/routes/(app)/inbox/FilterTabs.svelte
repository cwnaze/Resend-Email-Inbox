<script lang="ts">
	/**
	 * The All / Unread / Read filter control (US-F03).
	 *
	 * Real `<a>` links, not buttons with client-side state: the filter lives in
	 * the URL (`?filter=unread`), so it has to survive a refresh and be
	 * reachable by back-navigation, and links give that plus keyboard and
	 * middle-click behaviour for free with no JS of our own.
	 */
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import {
		INBOX_FILTERS,
		inboxFilterLabel,
		inboxFilterSearch,
		type InboxFilter
	} from '$lib/inbox/filter';

	let { current }: { current: InboxFilter } = $props();

	// Built off the live URL rather than from scratch so US-F04's `?q=` (FR-3)
	// isn't dropped when the filter changes.
	const links = $derived(
		INBOX_FILTERS.map((filter) => ({
			filter,
			label: inboxFilterLabel(filter),
			search: inboxFilterSearch(page.url.searchParams, filter)
		}))
	);
</script>

<nav aria-label="Filter threads" class="flex items-center gap-1 px-2 pb-2 sm:px-4">
	{#each links as link (link.filter)}
		<!--
			The `resolve()` call has to sit in the `href` attribute itself —
			`svelte/no-navigation-without-resolve` inspects the attribute expression,
			so precomputing a full href above and passing it down fails lint. Only
			the query string is derived.

			`aria-current="true"` rather than `"page"`: all three links address the
			same page, so "page" would be asserted by whichever one is active for a
			reason that isn't really about location.
		-->
		<a
			href="{resolve('/(app)/inbox')}{link.search}"
			aria-current={link.filter === current ? 'true' : undefined}
			class="tab text-xs">{link.label}</a
		>
	{/each}
</nav>

<style>
	/*
	 * The same bracket treatment as the shell's nav: the brackets are always there, folded in and
	 * transparent; hover or focus slides them in faintly, the current filter holds them in ochre.
	 * They are positioned in the link's padding, so the word never moves.
	 */
	.tab {
		position: relative;
		padding: 0.25rem 0.625rem;
		color: var(--color-text-muted);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.tab:is(:hover, :focus-visible) {
		color: var(--color-text-primary);
	}
	.tab[aria-current='true'] {
		font-weight: 600;
		color: var(--color-text-primary);
	}
	.tab::before,
	.tab::after {
		position: absolute;
		top: 0.25rem;
		color: var(--color-accent-secondary);
		opacity: 0;
		transition:
			opacity var(--duration-fast) var(--ease-standard),
			transform var(--duration) var(--ease-quart);
	}
	.tab::before {
		content: '[' / '';
		left: 0;
		transform: translateX(0.35em);
	}
	.tab::after {
		content: ']' / '';
		right: 0;
		transform: translateX(-0.35em);
	}
	.tab:is(:hover, :focus-visible)::before,
	.tab:is(:hover, :focus-visible)::after {
		opacity: 0.55;
		transform: none;
	}
	.tab[aria-current='true']::before,
	.tab[aria-current='true']::after {
		opacity: 1;
		transform: none;
	}
</style>
