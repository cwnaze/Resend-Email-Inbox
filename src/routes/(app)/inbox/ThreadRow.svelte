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
	 *
	 * US-M06 adds, left to right: a `[ ]` select box (joins the selection
	 * toolbar's form, so it works without JavaScript), and on the right, row
	 * actions (archive or move to Inbox, trash or restore, mark read or unread)
	 * that take the date's place while the row is hovered or has keyboard focus.
	 * They are a desktop convenience only: on a touch screen they never show, and
	 * every one of them is in the selection toolbar, one tap on the box away.
	 * Mail the owner sent shows "To: <recipient>" where the sender would be.
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { relativeTime } from '$lib/inbox/format';
	import { clock } from '$lib/inbox/live.svelte';
	import { mailboxSearch, type Mailbox } from '$lib/inbox/mailbox';
	import {
		moveThreadOps,
		THREAD_ID_FIELD,
		threadActionSearch,
		threadOpLabel,
		type ThreadOp
	} from '$lib/inbox/thread-ops';
	import { enhanceThreadOp } from '$lib/inbox/thread-action-client';
	import Highlight from './Highlight.svelte';
	import { SELECTION_FORM_ID, threadSelection } from '$lib/inbox/selection.svelte';
	import SelectBox from './SelectBox.svelte';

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
			/** "To:" label for mail the owner sent (first recipient, +N), else `''`. */
			recipient: string;
			/** Every recipient of that mail, for the tooltip. */
			recipients: string;
			snippet: string;
			messageCount: number;
			isRead: boolean;
			isStarred: boolean;
			isArchived: boolean;
			isTrashed: boolean;
			lastMessageAt: Date;
		};
		/** The mailbox the list shows; rides on the thread link so Back returns here (US-M01). */
		mailbox: Mailbox;
		/** The active search's terms to mark in the subject and snippet (US-M05). */
		highlight?: { subject: readonly string[]; snippet: readonly string[] };
	} = $props();

	// Ticks on the live inbox's shared 30s clock (US-M08), one timer for the whole
	// list rather than one per row, and stopped while the tab is hidden.
	const timestamp = $derived(relativeTime(thread.lastMessageAt, clock.now));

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

	// Row actions (US-M06). One form, one submit button per op; the button says which.
	// From the row's own state, not the page's mailbox (an `in:` search mixes mailboxes),
	// so each offered op changes this thread and its Undo restores exactly that.
	const moves = $derived(moveThreadOps(mailbox, [thread]));
	const readOp = $derived<ThreadOp>(thread.isRead ? 'markUnread' : 'markRead');
	const rowOps = $derived(
		[moves.archive, moves.trash, readOp].filter((op): op is ThreadOp => op !== null)
	);
	const who = $derived(thread.recipient ? `To: ${thread.recipient}` : thread.sender);
	const rowName = $derived(`${who}: ${thread.subject || 'no subject'}`);

	/** The glyph for each row action: tray, tray out, bin, back, and the gutter's own marks. */
	function opGlyph(op: ThreadOp): string {
		switch (op) {
			case 'archive':
				return '\\_/';
			case 'unarchive':
				return '\\^/';
			case 'trash':
				return '-x-';
			case 'restore':
				return "<-'";
			case 'markRead':
				return ' . ';
			case 'markUnread':
				return ' * ';
			default:
				return '';
		}
	}

	let rowEl: HTMLDivElement | undefined = $state();

	const submitRowOp: SubmitFunction = async (input) => {
		const op = input.submitter?.getAttribute('data-op') as ThreadOp | null;
		if (!op) {
			input.cancel();
			return;
		}
		// A move takes this row out of the list. Keep the keyboard where it was: on the
		// next row's link (or the previous one at the end of the list).
		const item = rowEl?.closest('li');
		const neighbour = (
			item?.nextElementSibling ?? item?.previousElementSibling
		)?.querySelector<HTMLElement>('a[data-thread-link]');
		const after = await enhanceThreadOp(op, [thread.id])(input);
		return async (options) => {
			if (after) await after(options);
			if (!rowEl?.isConnected && neighbour?.isConnected) neighbour.focus();
		};
	};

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
	A row is the select box, the thread link, the row actions and the star toggle, side by side
	rather than nested (a control inside a link is not a thing a keyboard or a screen reader can
	make sense of). The hover and focus lift is on the row, so the whole strip reads as one line of
	the chart; a selected row stays lifted.
-->
<div
	bind:this={rowEl}
	class="row group relative flex border-b border-border/70 transition-colors duration-fast ease-standard focus-within:bg-raised hover:bg-raised"
>
	<!-- Starts at the same inset as the select-all box in `SelectionBar`, so they line up. -->
	<div class="flex w-10 shrink-0 items-start pt-3 pl-3 sm:w-12 sm:pl-5">
		<SelectBox
			checked={threadSelection.has(thread.id)}
			label={`Select ${rowName}`}
			form={SELECTION_FORM_ID}
			name={THREAD_ID_FIELD}
			value={thread.id}
			onclick={(event) =>
				threadSelection.set(thread.id, event.currentTarget.checked, { range: event.shiftKey })}
		/>
	</div>

	<!--
		`preload-data="tap"` overrides the app-wide `hover` default from `app.html`
		on purpose: this link's load marks the thread read (US-F02), so preloading
		on hover would clear the unread state of every row the pointer crosses.
	-->
	<a
		{href}
		data-thread-link
		data-sveltekit-preload-data="tap"
		class="grid min-w-0 flex-1 grid-cols-[1.25rem_minmax(0,1fr)] py-3 focus-visible:outline-offset-[-2px]"
	>
		<span class="pt-px text-sm font-bold text-accent" aria-hidden="true">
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
				{#if thread.recipient}
					<span
						title={thread.recipients}
						class="min-w-0 flex-1 truncate text-sm {thread.isRead
							? 'font-normal text-text-muted'
							: 'font-semibold text-text-primary'}"
					>
						<span class="text-xs font-normal text-accent-secondary">To:</span>
						{thread.recipient}
					</span>
				{:else}
					<span
						title={thread.senderEmail}
						class="min-w-0 flex-1 truncate text-sm {thread.isRead
							? 'font-normal text-text-muted'
							: 'font-semibold text-text-primary'}"
					>
						{thread.sender}
					</span>
				{/if}
				{#if thread.messageCount > 1}
					<span class="count shrink-0 px-1 text-2xs" title="{thread.messageCount} messages"
						>{thread.messageCount}</span
					>
				{/if}
				<time
					datetime={thread.lastMessageAt.toISOString()}
					class="date shrink-0 text-2xs text-text-muted {thread.isRead ? '' : 'text-text-primary'}"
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
		Row actions: compact glyph buttons over the date's place, shown on hover (pointer devices
		only) or while keyboard focus is inside the row. Each label names the thread.
	-->
	<div class="relative flex shrink-0">
		<form
			method="POST"
			use:enhance={submitRowOp}
			class="row-actions absolute top-2 right-full flex bg-raised"
		>
			<input type="hidden" name={THREAD_ID_FIELD} value={thread.id} />
			{#each rowOps as op (op)}
				<button
					type="submit"
					data-op={op}
					formaction={threadActionSearch(op, page.url.searchParams)}
					aria-label={`${threadOpLabel(op)}: ${rowName}`}
					title={threadOpLabel(op)}
					class="row-op"
					class:unread={op === 'markUnread'}
				>
					<span aria-hidden="true">{opGlyph(op)}</span>
				</button>
			{/each}
		</form>

		<!--
			The flag is a survey flag planted on the chart, `|>`: ochre when starred, a neatline ghost
			when not. Not `*` — that already means unread in the gutter. `aria-pressed` carries the
			state and the label names the thread, since every row has one.
		-->
		<form method="POST" action={starAction} use:enhance={submitStar} class="flex">
			<input type="hidden" name={THREAD_ID_FIELD} value={thread.id} />
			<button
				type="submit"
				aria-pressed={starred}
				aria-label={`Star ${rowName}`}
				title={starred ? 'Unstar' : 'Star'}
				class="star px-3 pt-3 pb-2 text-sm font-bold sm:px-4"
				class:on={starred}
				class:plant={optimistic === true}
			>
				<span aria-hidden="true" class="flag">|&gt;</span>
			</button>
		</form>
	</div>
</div>

<style>
	/* A selected row stays one band up, like a hovered one, with JS or without. */
	.row:has(:global(input[type='checkbox']:checked)) {
		background-color: var(--color-raised);
	}
	/* Pressing a row sinks it back toward the plate for an instant: the click is heard. */
	.row:has(a[data-thread-link]:active) {
		background-color: color-mix(in srgb, var(--color-raised) 55%, var(--color-surface));
		transition-duration: var(--duration-instant);
	}

	/*
	 * Row actions slide in from the right over the date's place, which fades out under them.
	 * Transparent rather than `visibility: hidden`: hidden controls drop out of the tab order,
	 * and Chrome then sends Tab from the row's link to the page body. Transparent ones stay
	 * reachable and appear as keyboard focus reaches the row.
	 */
	.row-actions {
		opacity: 0;
		pointer-events: none;
		transform: translateX(8px);
		transition:
			opacity var(--duration-fast) var(--ease-standard),
			transform var(--duration) var(--ease-quart);
	}
	.date {
		transition: opacity var(--duration-fast) var(--ease-standard);
	}
	.row:has(:global(:focus-visible)) .row-actions {
		opacity: 1;
		pointer-events: auto;
		transform: none;
	}
	.row:has(:global(:focus-visible)) .date {
		opacity: 0;
	}
	/* Hover is a pointer affordance only: on a touch screen the toolbar carries these. */
	@media (hover: hover) {
		.row:hover .row-actions {
			opacity: 1;
			pointer-events: auto;
			transform: none;
		}
		.row:hover .date {
			opacity: 0;
		}
	}
	.row-op {
		display: inline-block;
		min-height: 1.5rem;
		padding: 0.375rem 0.5rem;
		font-size: var(--text-xs);
		font-weight: 700;
		white-space: pre;
		line-height: 1;
		color: var(--color-text-muted);
		cursor: pointer;
		transition:
			color var(--duration-fast) var(--ease-standard),
			transform var(--duration-fast) var(--ease-quart);
	}
	.row-op:is(:hover, :focus-visible) {
		color: var(--color-accent);
		transform: translateY(-1px);
	}
	.row-op:active {
		transform: translateY(1px);
		transition-duration: var(--duration-instant);
	}
	.row-op.unread {
		color: var(--color-accent);
	}
	.row-op:focus-visible {
		outline-offset: -1px;
	}

	/* The message count: a neatline chip that warms with its row. */
	.count {
		border: 1px solid var(--color-border);
		color: var(--color-text-muted);
		transition: border-color var(--duration-fast) var(--ease-standard);
	}
	.row:is(:hover, :focus-within) .count {
		border-color: var(--color-text-muted);
	}

	.star {
		align-self: flex-start;
		color: var(--color-border);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.star .flag {
		display: inline-block;
		transition: transform var(--duration) var(--ease-quart);
	}
	.row:hover .star:not(.on) {
		color: var(--color-text-muted);
	}
	.star:is(:hover, :focus-visible),
	.star.on {
		color: var(--color-accent-secondary);
	}
	.star:is(:hover, :focus-visible) .flag {
		transform: translateY(-1px);
	}
	.star:active .flag {
		transform: translateY(1px);
		transition-duration: var(--duration-instant);
	}
	/* Starring plants the flag: it drops in from just above (`plant`, layout.css). */
	.star.plant .flag {
		animation: plant var(--duration-slow) var(--ease-standard);
	}
</style>
