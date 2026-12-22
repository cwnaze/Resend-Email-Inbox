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
	 * (US-F04) all layer onto this list rather than replacing it. So do the
	 * mailboxes (US-M01): one page, `?box=` picks which, and the heading, counts,
	 * empty state and (in Trash) the Empty trash control follow it.
	 */
	import { page } from '$app/state';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import BigAscii from '$lib/ascii/BigAscii.svelte';
	import { plate } from '$lib/ascii/plate';
	import ThreadRow from './ThreadRow.svelte';
	import FilterTabs from './FilterTabs.svelte';
	import SearchBox from './SearchBox.svelte';
	import LoadMore from './LoadMore.svelte';
	import ConfirmAction from './ConfirmAction.svelte';
	import SelectionBar from './SelectionBar.svelte'; // US-M06: select-all + selection toolbar
	import NewMailBar from './NewMailBar.svelte';
	import { mailboxEmptyCopy, mailboxHeadingSplit, mailboxLabel } from '$lib/inbox/mailbox';
	import { threadActionSearch } from '$lib/inbox/thread-ops';
	import { parseInboxSearch } from '$lib/inbox/search';
	import { toast } from '$lib/components/toast.svelte';
	import { invalidateAll } from '$app/navigation';
	import type { SubmitFunction } from '@sveltejs/kit';
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { live } from '$lib/inbox/live.svelte';
	import { threadSelection } from '$lib/inbox/selection.svelte';
	import { LIST_THROUGH_PARAM } from '$lib/inbox/params';
	import { provideListSelection } from '$lib/shortcuts/list-cursor';
	import { entersAt, reveal, stagger } from '$lib/motion';

	let { data }: { data: PageData } = $props();

	// Integration of the live inbox (US-M08) with selection (US-M06) and Load more (US-M05):
	// an in-place refresh would drop a selection in progress or the pages Load more appended,
	// so while either exists the list is held and new mail waits behind the "N new" bar.
	$effect(() => {
		if (threadSelection.count === 0 && !page.url.searchParams.has(LIST_THROUGH_PARAM)) return;
		// `untrack`: holdList reads and writes `live.holds`, which must not become a dependency
		// of this effect (it would re-run itself forever).
		return untrack(() => live.holdList());
	});

	// Keyboard shortcuts (US-M07) act on the real selection (US-M06): x toggles the cursor row,
	// and e / # / s / Shift+U / Shift+I act on the selection when it is not empty.
	$effect(() =>
		provideListSelection({
			toggle: (id) => threadSelection.toggle(id),
			selected: () => threadSelection.ids
		})
	);

	// An empty list means something different under a search or a filter than in
	// a genuinely empty inbox, and "New mail will show up here" would be
	// misleading advice when the mail exists and is simply narrowed out. A search
	// with no hits takes precedence over the filter copy: the query is what the
	// owner just typed, so it's the likelier thing to adjust.
	function emptyStateCopy(query: string, filter: PageData['filter'], mailbox: PageData['mailbox']) {
		const where = mailboxLabel(mailbox);
		if (query !== '') {
			// An `in:` operator searched somewhere other than this page's mailbox (US-M05).
			if (parseInboxSearch(query).mailbox !== null) {
				return { message: 'No matching threads', subCopy: `Nothing matches “${query}”.` };
			}
			return {
				message: 'No matching threads',
				subCopy: `Nothing in ${where} matches “${query}”. Try fewer words, or in:anywhere to search every mailbox.`
			};
		}
		if (filter === 'unread') {
			return { message: 'Nothing unread', subCopy: `Every thread in ${where} has been read.` };
		}
		if (filter === 'read') {
			return { message: 'Nothing read yet', subCopy: 'Threads you open will show up here.' };
		}
		return mailboxEmptyCopy(mailbox);
	}

	const emptyCopy = $derived(emptyStateCopy(data.query, data.filter, data.mailbox));
	// The real count for this view, from the load (not just the rows loaded so far).
	const unread = $derived(data.unread);
	const label = $derived(mailboxLabel(data.mailbox));

	// Empty trash (US-M01), behind `ConfirmAction`. Enhanced, it stays on Trash,
	// refreshes and says so. There is no Undo: this is the one list action that
	// destroys mail, which is why it asks first instead.
	const submitEmptyTrash =
		(close: () => void): SubmitFunction =>
		() =>
		async ({ result }) => {
			close();
			if (result.type === 'redirect') {
				await invalidateAll();
				toast.show('Trash emptied. Those threads are gone for good.');
			} else {
				toast.show('Couldn’t empty the trash. Try again.', { tone: 'danger' });
			}
		};
</script>

<svelte:head>
	<!-- The live inbox (US-M08) puts the unread count in front: "(3) Inbox". -->
	<title>{data.mailbox === 'inbox' ? 'Inbox' : `${label} — Inbox`}</title>
</svelte:head>

<!--
	Capped and centered while the list has the full pane to itself, on a raised plate over the
	contour field. The cap stops applying if the deferred list/detail split (see above) ever moves
	this into a fixed-width column.
-->
<div class="mx-auto w-full max-w-[860px] px-3 pt-5 pb-16 sm:px-6 sm:pt-9">
	<section use:plate={1} class="enter-plate flex min-h-[60vh] flex-col plate">
		<header
			class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-4 pt-5 pb-4 sm:px-6 sm:pt-6"
		>
			<h1 class="w-full max-w-[540px]">
				<span class="sr-only">{label}</span>
				<!-- Keyed so a mailbox switch replays the terrace slide, as a new page would. -->
				{#key data.mailbox}
					<BigAscii text={data.mailbox} split={mailboxHeadingSplit(data.mailbox)} />
				{/key}
			</h1>
			<p class="flex gap-3 text-xs text-text-muted">
				<span>{data.total} {data.total === 1 ? 'thread' : 'threads'}</span>
				{#if unread > 0}
					<span class="font-semibold text-accent"
						><span aria-hidden="true">* </span>{unread} unread</span
					>
				{/if}
			</p>
		</header>

		<div class="border-y border-border bg-sunken/60">
			<SearchBox
				query={data.query}
				filter={data.filter}
				mailbox={data.mailbox}
				total={data.total}
			/>
			<div class="flex flex-wrap items-center justify-between gap-x-3">
				<FilterTabs current={data.filter} />
				<!-- Only for the whole Trash: under a search or filter the list is a subset, and the
				     purge would reach threads the owner can't see. -->
				{#if data.mailbox === 'trash' && data.threads.length > 0 && !data.query && data.filter === 'all'}
					<!-- `ml-auto`: right-aligned even when it wraps under the tabs on a phone, so the
					     right-anchored question slip opens inside the screen. -->
					<div class="ml-auto px-2 pb-2 sm:px-4">
						<ConfirmAction
							label="Empty trash"
							question="Delete every thread in Trash forever, with its messages and attachments? This can’t be undone."
							action={threadActionSearch('emptyTrash', page.url.searchParams)}
							submit={submitEmptyTrash}
						/>
					</div>
				{/if}
			</div>
		</div>

		<!-- "N new messages [Show]" when new mail couldn't be put in place under the owner (US-M08). -->
		<NewMailBar />

		{#if data.threads.length === 0}
			<div class="flex flex-1 items-center justify-center p-8">
				<EmptyState message={emptyCopy.message} subCopy={emptyCopy.subCopy} />
			</div>
		{:else}
			<!-- US-M06: the list header / selection toolbar. A direct child of this section, which
			     its CSS relies on (it shows the toolbar by `:has()` on the rows' checked boxes). -->
			<SelectionBar threads={data.threads} mailbox={data.mailbox} />
			<ul class="flex flex-col">
				<!-- Rows are printed onto the plate in a capped stagger (a page Load more appends
				     staggers from its own first row), and rows below the fold rise in as they
				     scroll into view (`$lib/motion`). -->
				{#each data.threads as thread, i (thread.id)}
					{@const enter = stagger(entersAt(i, data.pageSize))}
					<li class:enter-row={enter !== null} style={enter} use:reveal>
						<ThreadRow {thread} mailbox={data.mailbox} highlight={data.highlight} />
					</li>
				{/each}
			</ul>
			<!-- US-M05: paging lives at the list's foot (see LoadMore.svelte). -->
			<LoadMore
				shown={data.threads.length}
				total={data.total}
				hasMore={data.hasMore}
				capped={data.capped}
				last={data.threads.at(-1)}
			/>
		{/if}
	</section>
</div>
