<script lang="ts">
	/**
	 * The list's bottom (US-M05): how much of the list is on screen, and "Load
	 * more".
	 *
	 * "Load more" is a real link to `?through=<the last row's cursor>`, which the
	 * load answers with every thread down to that row plus the next page. So it
	 * works with JS off, a refresh or a thread action's redirect reproduces the
	 * same list, and with JS SvelteKit's client navigation only appends rows
	 * (the `#each` is keyed by thread id). `replacestate` keeps paging out of
	 * the history (Back leaves the list rather than un-paging it), `noscroll`
	 * and `keepfocus` leave the reader where they are.
	 */
	import { resolve } from '$app/paths';
	import { navigating, page } from '$app/state';
	import { loadMoreSearch, LIST_THROUGH_PARAM } from '$lib/inbox/params';

	let {
		shown,
		total,
		hasMore,
		capped,
		last
	}: {
		shown: number;
		total: number;
		hasMore: boolean;
		capped: boolean;
		/** The last row on screen, the cursor "Load more" continues from. */
		last: { id: string; lastMessageAt: Date } | undefined;
	} = $props();

	const moreSearch = $derived(
		last
			? loadMoreSearch(page.url.searchParams, {
					lastMessageAt: last.lastMessageAt.getTime(),
					id: last.id
				})
			: ''
	);

	// Pending only for a navigation to this same list with a deeper cursor, not
	// for opening a thread.
	const loading = $derived(
		navigating.to?.url.pathname === page.url.pathname &&
			navigating.to?.url.searchParams.has(LIST_THROUGH_PARAM) === true
	);
</script>

<div
	class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4 text-xs text-text-muted sm:px-6"
>
	<p role="status" class="stretch-condensed">
		{#if capped}
			Showing the newest {shown} of {total}. Search to reach older mail.
		{:else}
			{shown} of {total} {total === 1 ? 'thread' : 'threads'}
		{/if}
	</p>
	{#if hasMore && last}
		<a
			href="{resolve('/(app)/inbox')}{moreSearch}"
			data-sveltekit-noscroll
			data-sveltekit-keepfocus
			data-sveltekit-replacestate
			aria-busy={loading}
			class="btn more"
			><span aria-hidden="true" class="bracket">[&nbsp;</span>{loading
				? 'Loading…'
				: 'Load more'}<span aria-hidden="true" class="bracket">&nbsp;]</span></a
		>
	{/if}
</div>

<style>
	.more .bracket {
		color: var(--color-accent-secondary);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.more:is(:hover, :focus-visible) .bracket {
		color: var(--color-accent);
	}
	/* While the next page loads the brackets breathe, so the wait is visibly being worked on. */
	@media (prefers-reduced-motion: no-preference) {
		.more[aria-busy='true'] .bracket {
			animation: breathe 900ms var(--ease-standard) infinite alternate;
		}
	}
	@keyframes breathe {
		to {
			opacity: 0.35;
		}
	}
</style>
