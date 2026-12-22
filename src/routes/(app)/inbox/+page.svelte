<script lang="ts">
	/**
	 * The inbox thread list (US-F01).
	 *
	 * Renders full-width in the shell's main pane: the shell has no list
	 * column of its own (US-F01 removed the placeholder one — see
	 * `(app)/+layout.svelte`).
	 *
	 * US-F01/F02 expected US-G01 to move this list into an
	 * `inbox/+layout.svelte` beside the thread view. US-G01 built the thread
	 * view full-width instead and **deferred the split**: a layout load runs in
	 * parallel with the page load it wraps, so a list living in the layout would
	 * render from a snapshot taken before the thread page's `markThreadRead`
	 * (US-F02) committed — the row you just opened would keep its unread dot
	 * until some later navigation. Making the split correct means resolving that
	 * ordering first (a form action, or an explicit invalidation), which belongs
	 * with US-G04's mark-read-on-view criterion rather than here.
	 *
	 * Read/unread styling (US-F02), the read filter (US-F03) and search
	 * (US-F04) all layer onto this list rather than replacing it.
	 */
	import EmptyState from '$lib/components/EmptyState.svelte';
	import BigAscii from '$lib/ascii/BigAscii.svelte';
	import { plate } from '$lib/ascii/plate';
	import ThreadRow from './ThreadRow.svelte';
	import FilterTabs from './FilterTabs.svelte';
	import SearchBox from './SearchBox.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// An empty list means something different under a search or a filter than in
	// a genuinely empty inbox, and "New mail will show up here" would be
	// misleading advice when the mail exists and is simply narrowed out. A search
	// with no hits takes precedence over the filter copy: the query is what the
	// owner just typed, so it's the likelier thing to adjust.
	function emptyStateCopy(query: string, filter: PageData['filter']) {
		if (query !== '') {
			return {
				message: 'No matching threads',
				subCopy: `Nothing matches “${query}” in a subject or sender.`
			};
		}
		if (filter === 'unread') {
			return { message: 'Nothing unread', subCopy: 'Every thread has been read.' };
		}
		if (filter === 'read') {
			return { message: 'Nothing read yet', subCopy: 'Threads you open will show up here.' };
		}
		return { message: 'Nothing here yet', subCopy: 'New mail will show up here.' };
	}

	const emptyCopy = $derived(emptyStateCopy(data.query, data.filter));
	const unread = $derived(data.threads.filter((t) => !t.isRead).length);
</script>

<!--
	Capped and centered while the list has the full pane to itself, on a raised plate over the
	contour field. The cap stops applying if the deferred list/detail split (see above) ever moves
	this into a fixed-width column.
-->
<div class="mx-auto w-full max-w-[860px] px-3 pt-5 pb-16 sm:px-6 sm:pt-9">
	<section use:plate={1} class="flex min-h-[60vh] flex-col plate">
		<header
			class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-4 pt-5 pb-4 sm:px-6 sm:pt-6"
		>
			<h1 class="w-full max-w-[540px]">
				<span class="sr-only">Inbox</span>
				<BigAscii text="inbox" />
			</h1>
			<p class="flex gap-3 text-xs text-text-muted">
				<span>{data.threads.length} {data.threads.length === 1 ? 'thread' : 'threads'}</span>
				{#if unread > 0}
					<span class="font-semibold text-accent"
						><span aria-hidden="true">* </span>{unread} unread</span
					>
				{/if}
			</p>
		</header>

		<div class="border-y border-border bg-sunken/60">
			<SearchBox query={data.query} filter={data.filter} />
			<FilterTabs current={data.filter} />
		</div>

		{#if data.threads.length === 0}
			<div class="flex flex-1 items-center justify-center p-8">
				<EmptyState message={emptyCopy.message} subCopy={emptyCopy.subCopy} />
			</div>
		{:else}
			<ul class="flex flex-col">
				{#each data.threads as thread (thread.id)}
					<li>
						<ThreadRow {thread} />
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>
