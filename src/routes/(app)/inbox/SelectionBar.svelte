<script lang="ts">
	/**
	 * The thread list's header and, once rows are checked, its selection toolbar (US-M06).
	 *
	 * At rest it is a slim strip with the select-all box. When anything is selected the
	 * strip becomes the toolbar: "N selected", the moves this mailbox offers (Archive or
	 * Move to Inbox, Trash or Restore), Mark read / unread, Star / Unstar, Delete forever
	 * in Trash (behind an in-place confirmation), and Clear. It sticks to the top of the
	 * scroll pane, so a selection made far down the list can still be acted on.
	 *
	 * The strip is the selection `<form>` itself. Every row's box joins it with
	 * `form="thread-selection"`, so with JavaScript off a toolbar button is a plain POST
	 * of every checked id to that op's action (the same handlers, which check the
	 * session), and the toolbar shows by CSS `:has()` on any checked row box. With
	 * JavaScript, the selection lives in `threadSelection`; the post is enhanced, narrowed
	 * to the threads the op changes (so Undo is exact), and ends in one toast.
	 */
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { enhanceThreadOp } from '$lib/inbox/thread-action-client';
	import {
		moveThreadOps,
		THREAD_ID_FIELD,
		threadActionSearch,
		threadOpLabel,
		threadsChangedBy,
		type ThreadOp
	} from '$lib/inbox/thread-ops';
	import { MAILBOX_PARAM, type Mailbox } from '$lib/inbox/mailbox';
	import { INBOX_FILTER_PARAM } from '$lib/inbox/filter';
	import { INBOX_SEARCH_PARAM } from '$lib/inbox/search';
	import {
		SELECTION_FORM_ID,
		threadSelection,
		type SelectableThread
	} from '$lib/inbox/selection.svelte';
	import SelectBox from './SelectBox.svelte';

	let { threads, mailbox }: { threads: SelectableThread[]; mailbox: Mailbox } = $props();

	// What the list shows. A different view starts with nothing selected; rows added to the
	// same view (Load more, new mail) keep the selection.
	const view = $derived(
		[MAILBOX_PARAM, INBOX_FILTER_PARAM, INBOX_SEARCH_PARAM]
			.map((key) => page.url.searchParams.get(key) ?? '')
			.join('\u0000')
	);

	$effect(() => {
		threadSelection.sync(
			threads.map(({ id, isRead, isStarred }) => ({ id, isRead, isStarred })),
			view
		);
	});

	// Leaving the list (opening a thread) drops the selection, as in any mail client.
	$effect(() => () => threadSelection.reset());

	// Until hydration the select-all box can do nothing, and the count is unknown, so the
	// no-JS render says "Selected" rather than a number it can't keep current.
	let mounted = $state(false);
	onMount(() => (mounted = true));

	const moves = $derived(moveThreadOps(mailbox));
	const ops = $derived(
		[moves.archive, moves.trash, 'markRead', 'markUnread', 'star', 'unstar'].filter(
			(op): op is ThreadOp => op !== null
		)
	);

	/** With JS, an op that would change none of the selected rows is not offered. */
	function offered(op: ThreadOp): boolean {
		return !mounted || threadsChangedBy(op, threadSelection.threads).length > 0;
	}

	/** Shorter words under `sm`, so the toolbar wraps to two lines at most on a phone. */
	function shortLabel(op: ThreadOp): string {
		if (op === 'markRead') return 'Read';
		if (op === 'markUnread') return 'Unread';
		if (op === 'unarchive') return 'To Inbox';
		return threadOpLabel(op);
	}

	const deleteQuestion = $derived(
		!mounted
			? 'Delete the selected threads forever, with their messages and attachments? This can’t be undone.'
			: threadSelection.count === 1
				? 'Delete this thread forever, with its messages and attachments? This can’t be undone.'
				: `Delete these ${threadSelection.count} threads forever, with their messages and attachments? This can’t be undone.`
	);

	let form: HTMLFormElement | undefined = $state();
	let confirm: HTMLDetailsElement | undefined = $state();
	let confirmSummary: HTMLElement | undefined = $state();

	function closeConfirm(refocus: boolean) {
		if (!confirm?.open) return;
		confirm.open = false;
		if (refocus) confirmSummary?.focus();
	}

	const submit: SubmitFunction = async (input) => {
		const op = input.submitter?.getAttribute('data-op') as ThreadOp | null;
		const ids = op ? threadsChangedBy(op, threadSelection.threads) : [];
		if (!op || ids.length === 0) {
			input.cancel();
			return;
		}
		input.formData.delete(THREAD_ID_FIELD);
		for (const id of ids) input.formData.append(THREAD_ID_FIELD, id);
		closeConfirm(false);
		const after = await enhanceThreadOp(op, ids)(input);
		return async (options) => {
			if (after) await after(options);
			// A move empties the selection and the toolbar folds away under the button that was
			// pressed; land focus on the select-all box rather than on the page body.
			if (document.activeElement === document.body || !form?.contains(document.activeElement)) {
				form?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
			}
		};
	};
</script>

<svelte:document
	onkeydown={(event) => {
		if (event.key === 'Escape' && confirm?.open && confirm.contains(document.activeElement))
			closeConfirm(true);
	}}
/>

<form
	bind:this={form}
	id={SELECTION_FORM_ID}
	method="POST"
	use:enhance={submit}
	aria-label="Selected threads"
	class="bar sticky top-0 z-10 flex min-h-10 flex-wrap items-center gap-x-1 gap-y-1 border-b border-border/70 bg-surface py-1.5 pr-2 pl-3 sm:pr-4 sm:pl-5"
>
	<!--
		The box sits in the rows' box column, so select-all lines up above them. At rest its
		"Select all" words show beside it; once something is selected the count takes their place.
	-->
	<span class="flex h-7 shrink-0 items-center self-start">
		<SelectBox
			checked={threadSelection.all}
			indeterminate={threadSelection.count > 0 && !threadSelection.all}
			disabled={!mounted}
			text="Select all"
			label={threadSelection.all
				? 'Deselect all threads on this page'
				: 'Select all threads on this page'}
			onclick={() => (threadSelection.all ? threadSelection.clear() : threadSelection.selectAll())}
		/>
	</span>

	<div class="active min-w-0 flex-1 flex-wrap items-center gap-x-1 gap-y-1">
		<span class="mr-2 pl-1 text-xs font-semibold whitespace-nowrap text-text-primary">
			{mounted ? `${threadSelection.count} selected` : 'Selected'}
		</span>

		{#each ops as op (op)}
			<button
				type="submit"
				data-op={op}
				formaction={threadActionSearch(op, page.url.searchParams)}
				hidden={!offered(op)}
				class="action"
			>
				<span aria-hidden="true">[</span><span class="sm:hidden">{shortLabel(op)}</span><span
					class="hidden sm:inline">{threadOpLabel(op)}</span
				><span aria-hidden="true">]</span>
			</button>
		{/each}

		{#if mailbox === 'trash'}
			<details bind:this={confirm} class="confirm">
				<summary bind:this={confirmSummary} class="action danger">
					<span aria-hidden="true">[</span>Delete forever<span aria-hidden="true">]</span>
				</summary>
				<div class="panel">
					<p class="text-xs leading-relaxed text-text-primary">{deleteQuestion}</p>
					<div class="mt-3 flex justify-end gap-1">
						<button type="button" class="action" onclick={() => closeConfirm(true)}>
							<span aria-hidden="true">[</span>Cancel<span aria-hidden="true">]</span>
						</button>
						<button
							type="submit"
							name="confirm"
							value="yes"
							data-op="deleteForever"
							formaction={threadActionSearch('deleteForever', page.url.searchParams)}
							class="action destroy"
						>
							<span aria-hidden="true">[</span>Delete forever<span aria-hidden="true">]</span>
						</button>
					</div>
				</div>
			</details>
		{/if}

		<!-- `reset` unchecks every box in the form (rows join it by `form=`), JS or not. -->
		<button
			type="reset"
			class="action ml-auto text-text-muted"
			onclick={() => threadSelection.clear()}
		>
			<span aria-hidden="true">[</span>Clear<span class="sr-only"> selection</span><span
				aria-hidden="true">]</span
			>
		</button>
	</div>
</form>

<style>
	/*
	 * Which half of the strip shows is decided by CSS on the checked row boxes, not by
	 * component state, so it works before hydration and with JavaScript off. With JS the
	 * boxes' `checked` follows `threadSelection`, so the two can't disagree.
	 */
	.active {
		display: none;
	}
	:global(:has(input[name='threadId'][form='thread-selection']:checked)) > .bar .active {
		display: flex;
	}
	:global(:has(input[name='threadId'][form='thread-selection']:checked)) > .bar :global(.text) {
		display: none;
	}

	.action {
		display: inline-block;
		padding: 0.25rem 0.375rem;
		font-size: var(--text-xs);
		white-space: nowrap;
		color: var(--color-text-primary);
		cursor: pointer;
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.action[hidden] {
		display: none;
	}
	.action span[aria-hidden='true'] {
		color: var(--color-accent-secondary);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.action:hover,
	.action:hover span[aria-hidden='true'] {
		color: var(--color-accent);
	}

	/* Delete forever: the in-place question of `ConfirmAction`, inside this form. */
	.confirm {
		position: relative;
	}
	summary {
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	.action.danger {
		color: var(--color-text-muted);
	}
	.action.danger:hover,
	.action.danger:hover span[aria-hidden='true'],
	[open] > .action.danger,
	[open] > .action.danger span[aria-hidden='true'] {
		color: var(--color-danger);
	}
	.panel {
		position: absolute;
		top: calc(100% + 0.25rem);
		left: 0;
		z-index: 20;
		width: min(22rem, calc(100vw - 2rem));
		padding: 0.75rem;
		background: var(--color-raised);
		border: 1px solid var(--color-border);
	}
	/* On a phone the control can sit anywhere in a wrapped row; anchor the slip to the bar. */
	@media (max-width: 639px) {
		.confirm {
			position: static;
		}
		.panel {
			left: 0.75rem;
			right: auto;
		}
	}
	.action.destroy {
		color: var(--color-danger);
		border: 1px solid var(--color-danger);
		font-weight: 600;
	}
	.action.destroy span[aria-hidden='true'] {
		color: inherit;
	}
	.action.destroy:hover,
	.action.destroy:hover span[aria-hidden='true'] {
		background-color: var(--color-danger);
		color: var(--color-surface);
	}
</style>
