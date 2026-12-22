<script lang="ts">
	/**
	 * One thread in the inbox list (US-F01).
	 *
	 * A row on the inbox plate (DESIGN.md): sender and time on the first line,
	 * subject on the second, the snippet condensed and muted on the third. A
	 * hairline divider, not a card.
	 *
	 * Unread threads carry an ember `*` in the gutter and full-weight text;
	 * read threads step down to the muted tone (US-F02). The gutter keeps its
	 * width either way, so marking a thread read never shifts its text.
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { relativeTime } from '$lib/inbox/format';
	import { mailboxSearch, type Mailbox } from '$lib/inbox/mailbox';
	import { THREAD_ID_FIELD, threadActionSearch } from '$lib/inbox/thread-ops';
	import { enhanceThreadOp } from '$lib/inbox/thread-action-client';
	import Highlight from './Highlight.svelte';

	let {
		thread,
		mailbox,
		highlight = { subject: [], snippet: [] }
	}: {
		thread: {
			id: string;
			subject: string;
			sender: string;
			senderEmail: string;
			snippet: string;
			messageCount: number;
			isRead: boolean;
			isStarred: boolean;
			lastMessageAt: Date;
		};
		/** The mailbox the list shows; rides on the thread link so Back returns here (US-M01). */
		mailbox: Mailbox;
		/** The active search's terms to mark in the subject and snippet (US-M05). */
		highlight?: { subject: readonly string[]; snippet: readonly string[] };
	} = $props();

	// Recomputed on render rather than ticked on a timer: a relative label this
	// coarse ("2h ago") does not need a per-second interval for every row.
	const timestamp = $derived(relativeTime(thread.lastMessageAt));

	const href = $derived(
		`${resolve('/(app)/inbox/[threadId]', { threadId: thread.id })}${mailboxSearch(mailbox)}` as ResolvedPathname
	);

	// Star toggle (US-M01). Optimistic: the flag flips on submit and settles to the
	// server's answer when the list data refreshes, so a slow round trip still
	// feels like a switch. A failure drops the optimism and the toast says so.
	let optimistic = $state<boolean | null>(null);
	const starred = $derived(optimistic ?? thread.isStarred);
	const starOp = $derived(thread.isStarred ? 'unstar' : 'star');
	const starAction = $derived(threadActionSearch(starOp, page.url.searchParams));

	const submitStar: SubmitFunction = async (input) => {
		optimistic = !thread.isStarred;
		const after = await enhanceThreadOp(starOp, [thread.id])(input);
		return async (options) => {
			try {
				if (after) await after(options);
			} finally {
				optimistic = null;
			}
		};
	};
</script>

<!--
	A row is the thread link plus its star toggle, side by side rather than nested (a button inside
	a link is not a thing a keyboard or a screen reader can make sense of). The hover and focus lift
	is on the row, so the whole strip reads as one line of the chart.
-->
<div
	class="row group flex border-b border-border/70 transition-colors duration-fast ease-standard focus-within:bg-raised hover:bg-raised"
>
	<!--
		`preload-data="tap"` overrides the app-wide `hover` default from `app.html`
		on purpose: this link's load marks the thread read (US-F02), so preloading
		on hover would clear the unread state of every row the pointer crosses.
	-->
	<a
		{href}
		data-sveltekit-preload-data="tap"
		class="grid min-w-0 flex-1 grid-cols-[1.5rem_minmax(0,1fr)] py-3 pl-2 focus-visible:outline-offset-[-2px] sm:pl-4"
	>
		<span class="pt-px text-center text-sm font-bold text-accent" aria-hidden="true">
			{#if !thread.isRead}*{:else}<span
					class="text-border transition-colors duration-fast ease-standard group-hover:text-text-muted"
					>.</span
				>{/if}
		</span>

		<div class="min-w-0">
			<!-- The marker is decorative, so the unread state needs a text equivalent too. -->
			{#if !thread.isRead}
				<span class="sr-only">Unread.</span>
			{/if}

			<div class="flex items-baseline gap-3">
				<span
					title={thread.senderEmail}
					class="min-w-0 flex-1 truncate text-sm {thread.isRead
						? 'font-normal text-text-muted'
						: 'font-semibold text-text-primary'}"
				>
					{thread.sender}
				</span>
				{#if thread.messageCount > 1}
					<span
						class="shrink-0 border border-border px-1 text-2xs text-text-muted"
						title="{thread.messageCount} messages">{thread.messageCount}</span
					>
				{/if}
				<time
					datetime={thread.lastMessageAt.toISOString()}
					class="shrink-0 text-2xs text-text-muted {thread.isRead ? '' : 'text-text-primary'}"
				>
					{timestamp}
				</time>
			</div>

			<p
				class="mt-1 truncate text-sm {thread.isRead
					? 'text-text-muted'
					: 'font-medium text-text-primary'}"
			>
				<Highlight text={thread.subject} terms={highlight.subject} />
			</p>

			{#if thread.snippet}
				<p class="mt-1 truncate text-xs text-text-muted stretch-condensed">
					<Highlight text={thread.snippet} terms={highlight.snippet} />
				</p>
			{/if}
		</div>
	</a>

	<!--
		The flag is a survey flag planted on the chart, `|>`: ochre when starred, a neatline ghost
		when not. Not `*` — that already means unread in the gutter. `aria-pressed` carries the state
		and the label names the thread, since every row has one.
	-->
	<form method="POST" action={starAction} use:enhance={submitStar} class="flex shrink-0">
		<input type="hidden" name={THREAD_ID_FIELD} value={thread.id} />
		<button
			type="submit"
			aria-pressed={starred}
			aria-label={`Star thread from ${thread.sender}: ${thread.subject || 'no subject'}`}
			title={starred ? 'Unstar' : 'Star'}
			class="star px-3 pt-3 pb-2 text-sm font-bold sm:px-4"
			class:on={starred}
		>
			<span aria-hidden="true">|&gt;</span>
		</button>
	</form>
</div>

<style>
	.star {
		align-self: flex-start;
		color: var(--color-border);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.row:hover .star:not(.on) {
		color: var(--color-text-muted);
	}
	.star:hover,
	.star.on {
		color: var(--color-accent-secondary);
	}
</style>
