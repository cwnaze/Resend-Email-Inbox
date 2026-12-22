// The app's own shortcut bindings (US-M07), registered once by `Shortcuts.svelte`.
//
// **Same code paths as the buttons.** A key never has its own way of doing a
// thing:
// - On the thread view, `e` / `#` / `s` submit the toolbar's own form
//   (`requestSubmit`, so its `use:enhance` handler, its redirect and its Undo
//   toast all run), and `r` / `a` / `f` click the newest message's own Reply /
//   Reply all / Forward link.
// - On the list, `s` clicks the row's own star button. `e` / `#` / Shift+U /
//   Shift+I have no per-row button, so they post through `postThreadOp` — the
//   very request Undo makes, to the list route's thread actions — and then
//   `announceThreadOp`, the toast every thread action shows.
// Navigation goes through `resolve()` like every link.
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { tick } from 'svelte';
import { toast } from '$lib/components/toast.svelte';
import { mailboxLabel, mailboxSearch, type Mailbox } from '$lib/inbox/mailbox';
import { announceThreadOp, postThreadOp } from '$lib/inbox/thread-action-client';
import { moveThreadOps, threadsChangedBy, type ThreadOp } from '$lib/inbox/thread-ops';
import { threadSelection } from '$lib/inbox/selection.svelte';
import {
	cursorRow,
	listRows,
	listSelection,
	moveCursor,
	neighborThread,
	settleCursor
} from './list-cursor';
import type { Shortcut } from './registry.svelte';

export interface BindingContext {
	/** The mailbox the current page shows (list) or was opened from (thread). */
	mailbox: () => Mailbox;
	/** The open thread's id on the thread view, else null. */
	threadId: () => string | null;
	toggleHelp: () => void;
	/** Focus the search box, or go to the list and focus it there. */
	focusSearch: () => void;
	/** Mark that the next arrival on the list came from the keyboard (focus the cursor row). */
	keyboardBack: () => void;
	/**
	 * Navigation to a mailbox list / a thread in it. Supplied by the component: the
	 * `svelte/no-navigation-without-resolve` rule can only see a resolved `goto` target there.
	 */
	goList: (mailbox: Mailbox) => void;
	goThread: (threadId: string, mailbox: Mailbox) => void;
}

// -- Thread view: drive the page's own controls -------------------------------

/** The thread toolbar's form for the first of `ops` it currently shows. */
function toolbarForm(ops: ThreadOp[]): HTMLFormElement | null {
	const forms = document.querySelectorAll<HTMLFormElement>(
		'main [role="toolbar"][aria-label="Thread actions"] form'
	);
	for (const op of ops) {
		const pattern = new RegExp(`^\\?/${op}(&|$)`);
		for (const form of forms) if (pattern.test(form.getAttribute('action') ?? '')) return form;
	}
	return null;
}

function submitToolbar(ops: ThreadOp[]): void {
	toolbarForm(ops)?.requestSubmit();
}

/**
 * A link on the **newest** message whose query starts with `param=` (`replyTo`, `replyAll`,
 * `forwardOf`). Looked up inside the last message's own `<article>`, not as the last such
 * link on the page: Reply all only renders where it would copy someone, so the page's last
 * Reply all can belong to an older message.
 */
function newestMessageLink(param: string): HTMLAnchorElement | null {
	const articles = document.querySelectorAll<HTMLElement>('main article');
	const newest = articles.length > 0 ? articles[articles.length - 1] : null;
	return newest?.querySelector<HTMLAnchorElement>(`a[href*="?${param}="]`) ?? null;
}

// -- List: act on the selection, or the cursor row ----------------------------

function targetIds(): string[] {
	const selected = listSelection()?.selected() ?? [];
	if (selected.length > 0) return selected;
	const row = cursorRow();
	return row ? [row.id] : [];
}

/** The loaded rows' state for `ids`; empty unless the list knows every one of them. */
function knownRows(ids: string[]) {
	const known = threadSelection.rows.filter((t) => ids.includes(t.id));
	return known.length === ids.length ? known : [];
}

async function listOp(op: ThreadOp, requested: string[]): Promise<void> {
	// Narrow to the threads the op would change, as the selection toolbar does, so the Undo
	// toast reverses only those (marking read a half-read selection must not make the
	// already-read half unread on Undo). Rows the list doesn't know pass through as is.
	const known = threadSelection.rows.filter((t) => requested.includes(t.id));
	const ids = known.length === requested.length ? threadsChangedBy(op, known) : requested;
	if (ids.length === 0) return;
	if (await postThreadOp(op, ids)) {
		announceThreadOp(op, ids);
		await tick();
		settleCursor();
	} else {
		toast.show('That didn’t go through. Try again.', { tone: 'danger' });
	}
}

function starButton(row: HTMLElement): HTMLButtonElement | null {
	return row.querySelector<HTMLButtonElement>('form button[aria-pressed]');
}

export function defaultShortcuts(ctx: BindingContext): Shortcut[] {
	const mailboxKey = (key: string, mailbox: Mailbox): Shortcut => ({
		id: `global.go-${mailbox}`,
		scope: 'global',
		keys: [`g ${key}`],
		label: `Go to ${mailboxLabel(mailbox)}`,
		run: () => ctx.goList(mailbox)
	});

	return [
		// -- Thread list --------------------------------------------------------
		{
			id: 'list.next',
			scope: 'list',
			keys: ['j'],
			label: 'Next thread',
			run: () => void moveCursor(1)
		},
		{
			id: 'list.previous',
			scope: 'list',
			keys: ['k'],
			label: 'Previous thread',
			run: () => void moveCursor(-1)
		},
		{
			id: 'list.open',
			scope: 'list',
			keys: ['o', 'Enter'],
			label: 'Open the thread',
			run: () => cursorRow()?.link.click()
		},
		{
			id: 'list.select',
			scope: 'list',
			keys: ['x'],
			label: 'Select the thread',
			run: () => {
				const row = cursorRow();
				if (!row) return;
				const selection = listSelection();
				if (selection) selection.toggle(row.id);
				else row.el.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
			}
		},
		{
			id: 'list.archive',
			scope: 'list',
			keys: ['e'],
			label: 'Archive, or back to Inbox',
			run: () => {
				const ids = targetIds();
				const { archive } = moveThreadOps(ctx.mailbox(), knownRows(ids));
				if (archive === null) return;
				return listOp(archive, ids);
			}
		},
		{
			id: 'list.trash',
			scope: 'list',
			keys: ['#'],
			label: 'Move to Trash',
			run: () => {
				const ids = targetIds();
				const { trash } = moveThreadOps(ctx.mailbox(), knownRows(ids));
				// In Trash (or on trashed rows) `#` does nothing; Restore is a deliberate click.
				if (trash !== 'trash') return;
				return listOp(trash, ids);
			}
		},
		{
			id: 'list.star',
			scope: 'list',
			keys: ['s'],
			label: 'Star or unstar',
			run: () => {
				const selected = listSelection()?.selected() ?? [];
				if (selected.length > 0) {
					const rows = listRows().filter((r) => selected.includes(r.id));
					const allStarred = rows.every(
						(r) => starButton(r.el)?.getAttribute('aria-pressed') === 'true'
					);
					return listOp(allStarred ? 'unstar' : 'star', selected);
				}
				const row = cursorRow();
				if (row) starButton(row.el)?.click();
			}
		},
		{
			id: 'list.mark-unread',
			scope: 'list',
			keys: ['Shift+U'],
			label: 'Mark unread',
			run: () => listOp('markUnread', targetIds())
		},
		{
			id: 'list.mark-read',
			scope: 'list',
			keys: ['Shift+I'],
			label: 'Mark read',
			run: () => listOp('markRead', targetIds())
		},

		// -- Thread view --------------------------------------------------------
		{
			id: 'thread.archive',
			scope: 'thread',
			keys: ['e'],
			label: 'Archive, or back to Inbox',
			run: () => submitToolbar(['archive', 'unarchive'])
		},
		{
			id: 'thread.trash',
			scope: 'thread',
			keys: ['#'],
			label: 'Move to Trash',
			run: () => submitToolbar(['trash'])
		},
		{
			id: 'thread.star',
			scope: 'thread',
			keys: ['s'],
			label: 'Star or unstar',
			run: () => submitToolbar(['star', 'unstar'])
		},
		{
			id: 'thread.reply',
			scope: 'thread',
			keys: ['r'],
			label: 'Reply to the newest message',
			run: () => newestMessageLink('replyTo')?.click()
		},
		{
			id: 'thread.reply-all',
			scope: 'thread',
			keys: ['a'],
			label: 'Reply all',
			// A message to the owner alone has no Reply all; Reply is what "all" means then.
			run: () => (newestMessageLink('replyAll') ?? newestMessageLink('replyTo'))?.click()
		},
		{
			id: 'thread.forward',
			scope: 'thread',
			keys: ['f'],
			label: 'Forward',
			run: () => newestMessageLink('forwardOf')?.click()
		},
		{
			id: 'thread.back',
			scope: 'thread',
			keys: ['u', 'Escape'],
			label: 'Back to the list',
			run: () => {
				ctx.keyboardBack();
				ctx.goList(ctx.mailbox());
			}
		},
		...(
			[
				['j', 1, 'Next thread in the list'],
				['k', -1, 'Previous thread in the list']
			] as const
		).map(([key, step, label]): Shortcut => ({
			id: `thread.${step === 1 ? 'next' : 'previous'}`,
			scope: 'thread',
			keys: [key],
			label,
			run: () => {
				const id = ctx.threadId();
				const mailbox = ctx.mailbox();
				if (!id) return;
				const next = neighborThread(id, step, mailboxSearch(mailbox));
				if (next) ctx.goThread(next, mailbox);
				else
					toast.show(
						step === 1
							? 'That’s the last thread in the list.'
							: 'That’s the first thread in the list.',
						{ duration: 2500 }
					);
			}
		})),

		// -- Anywhere -----------------------------------------------------------
		{
			id: 'global.compose',
			scope: 'global',
			keys: ['c'],
			label: 'Compose',
			run: () => void goto(resolve('/(app)/compose'))
		},
		{
			id: 'global.search',
			scope: 'global',
			keys: ['/'],
			label: 'Search',
			run: () => ctx.focusSearch()
		},
		mailboxKey('i', 'inbox'),
		mailboxKey('s', 'starred'),
		mailboxKey('t', 'sent'),
		{
			id: 'global.go-drafts',
			scope: 'global',
			keys: ['g d'],
			label: 'Go to Drafts',
			run: () => void goto(resolve('/(app)/drafts'))
		},
		mailboxKey('a', 'archive'),
		mailboxKey('x', 'trash'),
		{
			id: 'global.go-contacts',
			scope: 'global',
			keys: ['g c'],
			label: 'Go to Contacts',
			run: () => void goto(resolve('/(app)/contacts'))
		},
		{
			id: 'global.help',
			scope: 'global',
			keys: ['?'],
			label: 'Show or hide these shortcuts',
			run: () => ctx.toggleHelp()
		}
	];
}
