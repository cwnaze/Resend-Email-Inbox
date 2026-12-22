<script lang="ts">
	/**
	 * The subject/sender search box (US-F04).
	 *
	 * A plain `method="GET"` form, no JS of our own: submitting navigates to
	 * `?q=…`, which is the whole feature — the URL is the state (FR-3), so a
	 * refresh, a back-navigation and a shared link reproduce the same results,
	 * and the narrowing happens in the load's query rather than by hiding rows
	 * the client already has. Same reasoning as `FilterTabs.svelte` using real
	 * links instead of buttons.
	 *
	 * The search lives here rather than in the `(app)` shell's top bar (where
	 * US-J02 put a non-functional placeholder input, removed by this story) for
	 * the same reason US-F01 took the placeholder thread list out of the shell:
	 * searching threads is part of the inbox subtree, and a future `/contacts`
	 * page would otherwise inherit a box that searches a list it isn't showing.
	 */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { MAX_INBOX_QUERY_LENGTH, INBOX_SEARCH_PARAM, inboxSearchSearch } from '$lib/inbox/search';
	import { DEFAULT_INBOX_FILTER, INBOX_FILTER_PARAM, type InboxFilter } from '$lib/inbox/filter';
	import { DEFAULT_MAILBOX, MAILBOX_PARAM, mailboxLabel, type Mailbox } from '$lib/inbox/mailbox';

	let { query, filter, mailbox }: { query: string; filter: InboxFilter; mailbox: Mailbox } =
		$props();

	// A GET submit replaces the entire query string with this form's fields, so
	// the active filter has to ride along as a hidden input or searching would
	// silently reset the view to All (FR-3 wants both at once).
	const filterValue = $derived(filter === DEFAULT_INBOX_FILTER ? null : filter);

	// Clearing goes through `inboxSearchSearch` so it *drops* `?q=` rather than
	// leaving an empty one behind, and keeps the filter.
	const clearSearch = $derived(inboxSearchSearch(page.url.searchParams, ''));
</script>

<form
	method="GET"
	action={resolve('/(app)/inbox')}
	role="search"
	data-sveltekit-keepfocus
	class="flex items-center gap-2 px-2 pt-3 pb-2 sm:px-4"
>
	{#if filterValue !== null}
		<input type="hidden" name={INBOX_FILTER_PARAM} value={filterValue} />
	{/if}
	<!-- Same reason as the filter: a search searches the mailbox you are in (US-M01). -->
	{#if mailbox !== DEFAULT_MAILBOX}
		<input type="hidden" name={MAILBOX_PARAM} value={mailbox} />
	{/if}

	<label class="sr-only" for="inbox-search"
		>Search {mailboxLabel(mailbox)} by subject or sender</label
	>
	<div
		class="flex min-w-0 flex-1 items-center border border-border bg-background transition-colors duration-fast ease-standard focus-within:border-accent"
	>
		<span class="pl-2.5 text-xs text-accent-secondary" aria-hidden="true">&gt;</span>
		<input
			id="inbox-search"
			type="search"
			name={INBOX_SEARCH_PARAM}
			value={query}
			maxlength={MAX_INBOX_QUERY_LENGTH}
			placeholder="search subject or sender"
			autocomplete="off"
			class="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm text-text-primary focus:outline-none"
		/>
	</div>

	<button
		type="submit"
		class="shrink-0 border border-border bg-surface px-3 py-1.5 text-xs text-text-primary transition-colors duration-fast ease-standard hover:border-accent hover:text-accent"
	>
		Search
	</button>

	{#if query !== ''}
		<!--
			`resolve()` has to sit in the `href` expression itself —
			`svelte/no-navigation-without-resolve` inspects the attribute, so a
			precomputed href fails lint. Only the query string is derived.
		-->
		<a
			href="{resolve('/(app)/inbox')}{clearSearch}"
			class="shrink-0 px-2 py-1 text-xs text-text-muted transition-colors duration-fast ease-standard hover:text-text-primary"
		>
			Clear
		</a>
	{/if}
</form>
