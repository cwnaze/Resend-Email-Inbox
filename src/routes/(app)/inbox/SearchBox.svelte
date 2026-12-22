<script lang="ts">
	/**
	 * The search box (US-F04), with operators, a hint and a results line (US-M05).
	 *
	 * A plain `method="GET"` form: submitting navigates to `?q=…`, which is the
	 * whole feature — the URL is the state (FR-3), so a refresh, a
	 * back-navigation and a shared link reproduce the same results, and the
	 * narrowing happens in the load's query rather than by hiding rows the
	 * client already has. The operators are parsed server-side from that one
	 * string (`parseInboxSearch`); nothing here needs JS except the hint's
	 * "type this for me" buttons.
	 *
	 * The search lives here rather than in the `(app)` shell's top bar for the
	 * same reason US-F01 took the placeholder thread list out of the shell:
	 * searching threads is part of the inbox subtree, and `/contacts` would
	 * otherwise inherit a box that searches a list it isn't showing.
	 */
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		MAX_INBOX_QUERY_LENGTH,
		INBOX_SEARCH_PARAM,
		SEARCH_OPERATORS,
		inboxSearchSearch,
		parseInboxSearch
	} from '$lib/inbox/search';
	import { DEFAULT_INBOX_FILTER, INBOX_FILTER_PARAM, type InboxFilter } from '$lib/inbox/filter';
	import { DEFAULT_MAILBOX, MAILBOX_PARAM, mailboxLabel, type Mailbox } from '$lib/inbox/mailbox';

	let {
		query,
		filter,
		mailbox,
		total
	}: { query: string; filter: InboxFilter; mailbox: Mailbox; total: number } = $props();

	// A GET submit replaces the entire query string with this form's fields, so
	// the active filter has to ride along as a hidden input or searching would
	// silently reset the view to All (FR-3 wants both at once).
	const filterValue = $derived(filter === DEFAULT_INBOX_FILTER ? null : filter);

	// Clearing goes through `inboxSearchSearch` so it *drops* `?q=` rather than
	// leaving an empty one behind, and keeps the filter.
	const clearSearch = $derived(inboxSearchSearch(page.url.searchParams, ''));

	// Where the results came from: an `in:` operator overrides the page's mailbox.
	const searchedIn = $derived.by(() => {
		const inBox = parseInboxSearch(query).mailbox;
		if (inBox === 'anywhere') return 'every mailbox';
		return mailboxLabel(inBox ?? mailbox);
	});

	let input = $state<HTMLInputElement>();
	let hint = $state<HTMLDetailsElement>();

	// Types an operator at the end of the box and puts the caret where its value
	// goes (inside the quotes for a phrase), so the hint teaches by doing.
	async function insertOperator(text: string) {
		if (!input) return;
		const current = input.value.replace(/\s+$/, '');
		input.value = `${current}${current === '' ? '' : ' '}${text}`.slice(0, MAX_INBOX_QUERY_LENGTH);
		if (hint) hint.open = false;
		await tick();
		input.focus();
		const caret = text === '""' ? input.value.length - 1 : input.value.length;
		input.setSelectionRange(caret, caret);
	}
</script>

<div class="px-2 pt-3 pb-2 sm:px-4">
	<form
		method="GET"
		action={resolve('/(app)/inbox')}
		role="search"
		data-sveltekit-keepfocus
		class="flex items-center gap-2"
	>
		{#if filterValue !== null}
			<input type="hidden" name={INBOX_FILTER_PARAM} value={filterValue} />
		{/if}
		<!-- Same reason as the filter: a search searches the mailbox you are in (US-M01). -->
		{#if mailbox !== DEFAULT_MAILBOX}
			<input type="hidden" name={MAILBOX_PARAM} value={mailbox} />
		{/if}

		<label class="sr-only" for="inbox-search">Search {mailboxLabel(mailbox)}</label>
		<div class="well prompt flex min-w-0 flex-1 items-center">
			<span class="caret pl-2.5 text-xs" aria-hidden="true">&gt;</span>
			<input
				bind:this={input}
				id="inbox-search"
				type="search"
				name={INBOX_SEARCH_PARAM}
				value={query}
				maxlength={MAX_INBOX_QUERY_LENGTH}
				placeholder="search mail"
				autocomplete="off"
				spellcheck="false"
				aria-describedby="inbox-search-hint"
				class="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm text-text-primary focus:outline-none"
			/>
		</div>

		<button type="submit" class="btn shrink-0">Search</button>
	</form>

	<!--
		The results line is a live region that is always mounted (a region must exist before its
		text changes to be announced), so a new search is read out without moving focus.
	-->
	<div role="status" class="contents">
		{#if query !== ''}
			<p class="mt-2 flex min-w-0 items-baseline gap-x-2 text-xs text-text-muted">
				<span class="min-w-0 truncate">
					<span class="font-semibold text-text-primary">{total}</span>
					{total === 1 ? 'result' : 'results'} for
					<span class="text-text-primary stretch-condensed">“{query}”</span>
					in {searchedIn}
				</span>
				<!--
					`resolve()` has to sit in the `href` expression itself —
					`svelte/no-navigation-without-resolve` inspects the attribute, so a
					precomputed href fails lint. Only the query string is derived.
				-->
				<a href="{resolve('/(app)/inbox')}{clearSearch}" class="act shrink-0 px-1">Clear</a>
			</p>
		{/if}
	</div>

	<details bind:this={hint} class="hint mt-1.5 text-2xs text-text-muted">
		<summary
			id="inbox-search-hint"
			class="flex cursor-pointer items-baseline gap-2 py-0.5 transition-colors duration-fast ease-standard select-none hover:text-text-primary"
		>
			<span class="shrink-0 text-accent-secondary" aria-hidden="true">?</span>
			<span class="shrink-0">operators</span>
			<span class="min-w-0 truncate stretch-condensed" aria-hidden="true">
				{#each SEARCH_OPERATORS as op (op.key)}<span>{op.key}</span>{op.key === '"'
						? '…"'
						: ''}&nbsp;
				{/each}
			</span>
		</summary>
		<ul class="mt-1.5 mb-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-0.5">
			{#each SEARCH_OPERATORS as op (op.key)}
				<li class="contents">
					<button
						type="button"
						onclick={() => insertOperator(op.insert)}
						class="op justify-self-start text-left text-text-primary stretch-condensed"
						title="Type {op.insert} into the search box"
						><span class="text-accent-secondary">{op.key}</span>{op.example}</button
					>
					<span class="min-w-0 stretch-condensed">{op.meaning}</span>
				</li>
			{/each}
		</ul>
	</details>
</div>

<style>
	/*
	 * The well's ember border is this field's focus indicator (docs/notes/ui.md),
	 * but the global, unlayered `:focus-visible` outline outranks Tailwind's
	 * layered `focus:outline-none`, and a text field always matches
	 * `:focus-visible`, so it drew a second ring inside the border.
	 */
	#inbox-search:focus-visible {
		outline: none;
	}
	/* The `>` prompt is the caret's mark: it warms and leans in while the field has focus. */
	.caret {
		display: inline-block;
		color: var(--color-accent-secondary);
		transition:
			color var(--duration-fast) var(--ease-standard),
			transform var(--duration) var(--ease-quart);
	}
	.prompt:focus-within .caret {
		color: var(--color-accent);
		transform: translateX(2px);
	}
	.hint summary {
		list-style: none;
	}
	.hint summary::-webkit-details-marker {
		display: none;
	}
	.hint[open] summary {
		color: var(--color-text-primary);
	}
	.hint[open] ul {
		animation: slip-open var(--duration) var(--ease-standard);
	}
	/* The `?` turns into the open legend's marker. */
	.hint summary > span:first-child {
		display: inline-block;
		transition: transform var(--duration) var(--ease-quart);
	}
	.hint[open] summary > span:first-child {
		transform: rotate(90deg);
	}
	.op {
		transition:
			color var(--duration-fast) var(--ease-standard),
			transform var(--duration-fast) var(--ease-quart);
	}
	.op:is(:hover, :focus-visible) {
		color: var(--color-accent);
		transform: translateX(2px);
	}
</style>
