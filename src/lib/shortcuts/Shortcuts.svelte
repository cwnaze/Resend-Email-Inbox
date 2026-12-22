<script lang="ts">
	/**
	 * Keyboard shortcuts (US-M07): the app's one keydown listener, the list cursor's look, and the
	 * `?` help overlay. Mount once, in the `(app)` shell. Bindings live in the registry
	 * (`registry.svelte.ts`, which documents how a feature adds its own); the defaults are in
	 * `bindings.ts`.
	 *
	 * The listener does nothing while focus is in a text field (input, textarea, select,
	 * contenteditable), with Ctrl/Cmd/Alt held, or for a key another handler already took
	 * (`defaultPrevented`). Enter is left to the browser on a focused link or button, and Escape to
	 * whatever is open (a `ConfirmAction` disclosure, this overlay). A key the sandboxed mail frame
	 * receives never reaches this document, so shortcuts pause while focus is inside a message body.
	 */
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { MAILBOX_PARAM, mailboxSearch, parseMailbox } from '$lib/inbox/mailbox';
	import { defaultShortcuts } from './bindings';
	import { clearCursor, rememberListOrder, setCursor } from './list-cursor';
	import {
		SEQUENCE_TIMEOUT_MS,
		keyStep,
		matchSteps,
		registerShortcuts,
		shortcutHelp,
		type ShortcutScope
	} from './registry.svelte';
	import ShortcutHelp from './ShortcutHelp.svelte';

	const LIST_ROUTE = '/(app)/inbox';
	const THREAD_ROUTE = '/(app)/inbox/[threadId]';

	const scope = $derived<ShortcutScope | null>(
		page.route.id === LIST_ROUTE ? 'list' : page.route.id === THREAD_ROUTE ? 'thread' : null
	);
	const mailbox = $derived(parseMailbox(page.url.searchParams.get(MAILBOX_PARAM)));

	let pending: string[] = [];
	let pendingTimer: ReturnType<typeof setTimeout> | undefined;
	let focusSearchAfterNav = false;
	let focusCursorAfterNav = false;

	function searchInput(): HTMLInputElement | null {
		return document.querySelector<HTMLInputElement>(
			'#inbox-search, main [role="search"] input[type="search"]'
		);
	}

	function focusSearch() {
		const input = searchInput();
		if (input) {
			input.focus();
			input.select();
			return;
		}
		focusSearchAfterNav = true;
		void goto(`${resolve('/(app)/inbox')}${mailboxSearch(mailbox)}` as ResolvedPathname);
	}

	$effect(() =>
		registerShortcuts(
			defaultShortcuts({
				mailbox: () => mailbox,
				threadId: () => (scope === 'thread' ? (page.params.threadId ?? null) : null),
				toggleHelp: () => (shortcutHelp.open = !shortcutHelp.open),
				focusSearch,
				keyboardBack: () => (focusCursorAfterNav = true),
				goList: (box) =>
					void goto(`${resolve('/(app)/inbox')}${mailboxSearch(box)}` as ResolvedPathname),
				goThread: (threadId, box) =>
					void goto(
						`${resolve('/(app)/inbox/[threadId]', { threadId })}${mailboxSearch(box)}` as ResolvedPathname
					)
			})
		)
	);

	function isTyping(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) return false;
		if (target.isContentEditable) return true;
		if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
		if (target instanceof HTMLInputElement) {
			// Checkboxes and buttons take no text; a shortcut there is fine.
			return !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(target.type);
		}
		return false;
	}

	function resetPending() {
		pending = [];
		clearTimeout(pendingTimer);
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || event.isComposing || isTyping(event.target)) return;
		const step = keyStep(event);
		if (step === null) return;

		// While the overlay is open only `?` (close) is ours; Escape and Tab belong to the dialog.
		if (shortcutHelp.open) {
			if (step === '?') {
				event.preventDefault();
				shortcutHelp.open = false;
			}
			return;
		}
		if (step === 'Enter' && event.target instanceof Element) {
			if (event.target.closest('a, button, summary, [role="button"], [contenteditable]')) return;
		}
		if (step === 'Escape' && document.querySelector('main details[open]')) return;

		const steps = [...pending, step];
		let result = matchSteps(steps, scope);
		// `g` then an unbound key: drop the `g` and read the key on its own.
		if (result.kind === 'none' && pending.length > 0) result = matchSteps([step], scope);
		resetPending();

		if (result.kind === 'pending') {
			event.preventDefault();
			pending = result.steps;
			pendingTimer = setTimeout(resetPending, SEQUENCE_TIMEOUT_MS);
			return;
		}
		if (result.kind === 'run') {
			event.preventDefault();
			void result.shortcut.run(event);
		}
	}

	// The list's order, for j/k on the thread view: taken as a thread is opened from it, so it is
	// exactly the rows that were on screen (Load more included).
	beforeNavigate(({ from, to }) => {
		resetPending();
		if (from?.route.id === LIST_ROUTE && to?.route.id === THREAD_ROUTE) {
			rememberListOrder(mailboxSearch(parseMailbox(from.url.searchParams.get(MAILBOX_PARAM))));
		}
	});

	afterNavigate(({ from, to }) => {
		if (to?.route.id === LIST_ROUTE) {
			const fromThread = from?.route.id === THREAD_ROUTE ? from.params?.threadId : undefined;
			if (fromThread) {
				// Back from a thread: the cursor waits on the row you read, as in Gmail.
				setCursor(fromThread, { focus: focusCursorAfterNav });
			} else if (from?.url.href !== to.url.href) {
				clearCursor();
			}
		}
		focusCursorAfterNav = false;
		if (focusSearchAfterNav) {
			focusSearchAfterNav = false;
			searchInput()?.focus();
		}
	});
</script>

<svelte:window {onkeydown} />

<ShortcutHelp />

<style>
	/*
	 * The list cursor (`data-kb-cursor`, set by `list-cursor.ts` on a row's <li>): the row lifts
	 * one band, like hover, and an ochre `>` prompt sits in the left gutter, the same mark the
	 * search box and the toast use for "here".
	 */
	:global([data-kb-cursor]) {
		position: relative;
		background: var(--color-raised);
	}
	:global([data-kb-cursor])::before {
		content: '>';
		position: absolute;
		top: 0.75rem;
		left: 0;
		width: 0.5rem;
		text-align: center;
		font-size: var(--text-xs);
		font-weight: 700;
		line-height: 1.3rem;
		color: var(--color-accent-secondary);
		pointer-events: none;
	}
	@media (min-width: 640px) {
		:global([data-kb-cursor])::before {
			left: 0.25rem;
		}
	}
</style>
