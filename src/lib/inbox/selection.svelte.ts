// Multi-select in the thread list (US-M06): which rows are checked, and acting
// on them. One shared instance, `threadSelection`, so the rows, the selection
// toolbar and keyboard shortcuts all read and write the same set.
//
// The API, for any caller (a keyboard shortcut, a later live-update feature):
//
//   import { threadSelection } from '$lib/inbox/selection.svelte';
//   threadSelection.toggle(id);                    // x
//   threadSelection.toggle(id, { range: true });   // shift+x: extend from the last toggle
//   threadSelection.set(id, true);                 // select / deselect one
//   threadSelection.selectAll();  threadSelection.clear();
//   threadSelection.has(id); threadSelection.count; threadSelection.ids;  // ordered like the list
//   await threadSelection.apply('archive');        // act on the selection, one Undo toast
//   await runThreadOp('trash', [id]);              // act on any rows (e.g. the focused one)
//
// The rows on screen are registered by the toolbar (`sync`), which the list
// page renders above them. `sync` drops any selected id that left the list
// (archived, filtered out, unstarred in Starred), and clears the selection when
// the view itself (mailbox, filter, search) changes. Rows appended by Load more
// or live updates keep the selection as it is.
//
// Not pure: it posts and navigates. The pure part (which ops a mailbox offers,
// which threads an op would change) is `thread-ops.ts`.
import { SvelteSet } from 'svelte/reactivity';
import { deserialize } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import { resolve } from '$app/paths';
import { toast } from '$lib/components/toast.svelte';
import { announceThreadOp } from './thread-action-client';
import { THREAD_ID_FIELD, threadsChangedBy, type ThreadOp } from './thread-ops';

/**
 * The `id` of the selection toolbar's `<form>`. Each row's checkbox joins it
 * with `form=`, so a toolbar button posts every checked row's id, with or
 * without JavaScript, though the rows are not inside the form.
 */
export const SELECTION_FORM_ID = 'thread-selection';

/** What the selection needs to know of a row: its id and the state ops narrow on. */
export type SelectableThread = {
	id: string;
	isRead: boolean;
	isStarred: boolean;
	isArchived: boolean;
	isTrashed: boolean;
};

class ThreadSelection {
	/** The rows on screen, in list order. Set by `sync`. */
	rows = $state<SelectableThread[]>([]);
	#selected = new SvelteSet<string>();
	/** The last row toggled without shift: where a shift-click range starts. */
	#anchor: string | null = null;
	#view: string | null = null;

	/** Selected ids in list order. */
	get ids(): string[] {
		return this.rows.filter((row) => this.#selected.has(row.id)).map((row) => row.id);
	}

	/** Selected rows in list order, with their read/star state. */
	get threads(): SelectableThread[] {
		return this.rows.filter((row) => this.#selected.has(row.id));
	}

	get count(): number {
		return this.#selected.size;
	}

	/** Every row on screen is selected (false for an empty list). */
	get all(): boolean {
		return this.rows.length > 0 && this.#selected.size === this.rows.length;
	}

	has(id: string): boolean {
		return this.#selected.has(id);
	}

	/**
	 * Selects or deselects `id`. With `range`, every row between the anchor (the
	 * last row toggled without it) and `id` takes the same state, as a
	 * shift-click does in any mail client.
	 */
	set(id: string, selected: boolean, options: { range?: boolean } = {}): void {
		const to = this.rows.findIndex((row) => row.id === id);
		if (to === -1) return;
		const from =
			options.range && this.#anchor ? this.rows.findIndex((r) => r.id === this.#anchor) : -1;
		if (from === -1) {
			if (selected) this.#selected.add(id);
			else this.#selected.delete(id);
			this.#anchor = id;
			return;
		}
		const [start, end] = from < to ? [from, to] : [to, from];
		for (const row of this.rows.slice(start, end + 1)) {
			if (selected) this.#selected.add(row.id);
			else this.#selected.delete(row.id);
		}
	}

	toggle(id: string, options: { range?: boolean } = {}): void {
		this.set(id, !this.#selected.has(id), options);
	}

	/** Selects every row on screen (this page of the list, not the whole mailbox). */
	selectAll(): void {
		for (const row of this.rows) this.#selected.add(row.id);
	}

	clear(): void {
		this.#selected.clear();
		this.#anchor = null;
	}

	/**
	 * Registers the rows on screen. `view` names what the list shows (mailbox,
	 * filter and search): a different view starts with nothing selected.
	 */
	sync(rows: SelectableThread[], view: string): void {
		if (view !== this.#view) {
			this.#view = view;
			this.clear();
		}
		this.rows = rows;
		const present = new Set(rows.map((row) => row.id));
		for (const id of [...this.#selected]) if (!present.has(id)) this.#selected.delete(id);
		if (this.#anchor && !present.has(this.#anchor)) this.#anchor = null;
	}

	/** Forgets the rows and the selection: the list left the screen. */
	reset(): void {
		this.clear();
		this.rows = [];
		this.#view = null;
	}

	/**
	 * Runs `op` on the selection, narrowed to the rows it would change (so Undo
	 * is exact), with one toast for the batch. `deleteForever` needs
	 * `{ confirm: true }`: it is the one op with no Undo, and the server refuses it
	 * without the confirmation. True when the server accepted it.
	 */
	async apply(op: ThreadOp, options: { confirm?: boolean } = {}): Promise<boolean> {
		const ids = threadsChangedBy(op, this.threads);
		if (ids.length === 0) return true;
		return runThreadOp(op, ids, options);
	}
}

export const threadSelection = new ThreadSelection();

/**
 * POSTs `op` for `ids` to the list's form actions (the same handlers the forms
 * use, so the session is checked there), refreshes the page's data and shows
 * the toast with Undo. True when the server accepted it.
 */
export async function runThreadOp(
	op: ThreadOp,
	ids: string[],
	options: { confirm?: boolean } = {}
): Promise<boolean> {
	if (ids.length === 0) return true;
	const body = new FormData();
	for (const id of ids) body.append(THREAD_ID_FIELD, id);
	if (options.confirm) body.append('confirm', 'yes');
	try {
		const response = await fetch(`${resolve('/(app)/inbox')}?/${op}`, {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const result = deserialize(await response.text());
		if (result.type !== 'redirect' && result.type !== 'success') {
			toast.show(
				result.type === 'error' && result.status === 401
					? 'Your session has ended. Log in again.'
					: 'That didn’t go through. Try again.',
				{ tone: 'danger' }
			);
			return false;
		}
		await invalidateAll();
		announceThreadOp(op, ids);
		return true;
	} catch {
		toast.show('That didn’t go through. Try again.', { tone: 'danger' });
		return false;
	}
}
