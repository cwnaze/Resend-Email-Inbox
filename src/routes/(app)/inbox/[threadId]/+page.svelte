<script lang="ts">
	/**
	 * The thread reading view (US-G01): every visible message in the thread,
	 * oldest first.
	 *
	 * This renders full-width in the shell's main pane. US-F01/F02's notes
	 * anticipated an `inbox/+layout.svelte` list/detail split landing here, and
	 * it is deliberately *not* part of this story — see the note in
	 * `../+page.svelte` for why it needs the mark-read side effect resolved
	 * first.
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import ThreadMessage from './ThreadMessage.svelte';
	import ConfirmAction from '../ConfirmAction.svelte';
	import NewInThreadNotice from './NewInThreadNotice.svelte';
	import { plate } from '$lib/ascii/plate';
	import { mailboxLabel, mailboxSearch } from '$lib/inbox/mailbox';
	import { THREAD_ID_FIELD, threadActionSearch, type ThreadOp } from '$lib/inbox/thread-ops';
	import { enhanceThreadOp } from '$lib/inbox/thread-action-client';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// Back goes to the mailbox the thread was opened from (`?box=`, US-M01).
	const backHref = $derived(
		`${resolve('/(app)/inbox')}${mailboxSearch(data.mailbox)}` as ResolvedPathname
	);

	// Thread actions (US-M01). Each form posts to this page's own action with the
	// page's params in the action URL (an action URL replaces the query), so the
	// server's redirect returns to the same mailbox. Star stays here; the rest
	// leave for the list, which is where their toast and its Undo appear.
	const STAYS: ThreadOp[] = ['star', 'unstar', 'markRead'];
	const actionFor = (op: ThreadOp) => threadActionSearch(op, page.url.searchParams);
	const enhanceFor = (op: ThreadOp) =>
		enhanceThreadOp(op, [data.threadId], { follow: !STAYS.includes(op) });
	const starOp = $derived<ThreadOp>(data.isStarred ? 'unstar' : 'star');
</script>

<svelte:head>
	<title>{data.subject || 'Thread'} — Inbox</title>
</svelte:head>

<!--
	Each message is its own raised plate (DESIGN.md): a conversation reads as stacked terraces,
	each casting its hachure shadow on the field between them.
-->
<section class="mx-auto flex w-full max-w-[860px] flex-col gap-7 px-3 pt-5 pb-16 sm:px-6 sm:pt-9">
	<header use:plate={1} class="plate px-4 py-4 sm:px-6 sm:py-5">
		<a
			href={backHref}
			class="text-xs text-text-muted transition-colors duration-fast ease-standard hover:text-accent"
		>
			<span aria-hidden="true">&lt;--&nbsp;</span>{mailboxLabel(data.mailbox)}
		</a>
		<h1
			class="mt-3 text-base leading-snug font-semibold text-balance text-text-primary stretch-wide"
		>
			{#if data.isStarred}<span class="mr-2 text-accent-secondary" aria-hidden="true">|&gt;</span
				><span class="sr-only">Starred. </span>{/if}{data.subject || '(no subject)'}
		</h1>
		<p class="mt-1.5 text-xs text-text-muted">
			{data.messages.length}
			{data.messages.length === 1 ? 'message' : 'messages'}{#if data.isTrashed}<span
					class="text-danger">&nbsp;· in Trash</span
				>{:else if data.isArchived}&nbsp;· archived{/if}
		</p>

		{#snippet threadAction(op: ThreadOp, word: string, tone: '' | 'danger' = '')}
			<form method="POST" action={actionFor(op)} use:enhance={enhanceFor(op)}>
				<input type="hidden" name={THREAD_ID_FIELD} value={data.threadId} />
				<button type="submit" class="action {tone}">
					<span aria-hidden="true">[</span>{word}<span aria-hidden="true">]</span>
				</button>
			</form>
		{/snippet}

		<!--
			The thread's toolbar. In Trash it is only the way out — Restore, or Delete forever behind
			its confirmation; anywhere else, the everyday four. Star is a toggle (`aria-pressed`)
			carrying the same `|>` flag as the list.
		-->
		<div
			role="toolbar"
			aria-label="Thread actions"
			class="mt-4 -mb-1 flex flex-wrap items-center gap-x-1 gap-y-1 border-t border-border/70 pt-3"
		>
			{#if data.isTrashed}
				{@render threadAction('restore', 'Restore')}
				<ConfirmAction
					label="Delete forever"
					question={`Delete this thread forever, with its ${data.messages.length === 1 ? 'message' : `${data.messages.length} messages`} and any attachments? This can’t be undone.`}
					action={actionFor('deleteForever')}
					submit={(close) => (input) => {
						close();
						return enhanceThreadOp('deleteForever', [data.threadId], { follow: true })(input);
					}}
					align="left"
				>
					<input type="hidden" name={THREAD_ID_FIELD} value={data.threadId} />
				</ConfirmAction>
			{:else}
				{#if data.isArchived}
					{@render threadAction('unarchive', 'Move to Inbox')}
				{:else}
					{@render threadAction('archive', 'Archive')}
				{/if}
				{@render threadAction('trash', 'Trash', 'danger')}
				{@render threadAction('markUnread', 'Mark unread')}
				<form method="POST" action={actionFor(starOp)} use:enhance={enhanceFor(starOp)}>
					<input type="hidden" name={THREAD_ID_FIELD} value={data.threadId} />
					<button type="submit" class="action star" aria-pressed={data.isStarred}>
						<span aria-hidden="true">[</span><span class="flag" aria-hidden="true">|&gt;&nbsp;</span
						>{data.isStarred ? 'Starred' : 'Star'}<span aria-hidden="true">]</span>
					</button>
				</form>
			{/if}
		</div>
	</header>

	<!-- "1 new message in this conversation [Show]" (US-M08): never refreshed under the reader. -->
	<NewInThreadNotice threadId={data.threadId} shown={data.messages.length} />

	{#each data.messages as message (message.id)}
		<ThreadMessage threadId={data.threadId} {message} />
	{/each}
</section>

<style>
	.action {
		display: inline-block;
		padding: 0.25rem 0.5rem;
		font-size: var(--text-xs);
		color: var(--color-text-primary);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.action span {
		color: var(--color-accent-secondary);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.action:hover,
	.action:hover span {
		color: var(--color-accent);
	}
	.action.danger {
		color: var(--color-text-muted);
	}
	.action.danger:hover,
	.action.danger:hover span {
		color: var(--color-danger);
	}
	/* The flag ghosts in neatline until the thread is starred, as in the list. */
	.action.star .flag {
		color: var(--color-border);
	}
	.action.star[aria-pressed='true'] .flag,
	.action.star:hover .flag {
		color: var(--color-accent-secondary);
	}
</style>
