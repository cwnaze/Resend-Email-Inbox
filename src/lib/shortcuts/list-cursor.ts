// The thread list's keyboard cursor (US-M07): which row `j`/`k` are on.
//
// Browser-only (it reads and marks the DOM), and deliberately owns no markup:
// the rows belong to `ThreadRow.svelte`, so the cursor is a `data-kb-cursor`
// attribute this module puts on the row's `<li>`, styled by `Shortcuts.svelte`
// (the ochre `>` and the raised band). A keyed `{#each}` keeps a row's element
// across data refreshes, so the mark survives `invalidateAll()`.
//
// **How rows are found:** every element in `<main>` holding a link to a thread
// (`/inbox/<id>`, not an attachment). The row is the link's `<li>` (or its
// parent when there is no list item). Keep "one thread link per row" true and
// the cursor needs no attribute from the row component.
//
// Also here: the seam for the bulk-selection feature (`provideListSelection`),
// and the list's order remembered for `j`/`k` on the thread view.

export const CURSOR_ATTR = 'data-kb-cursor';

export interface ListRow {
	id: string;
	el: HTMLElement;
	link: HTMLAnchorElement;
}

const THREAD_PATH = /^\/inbox\/([^/]+)\/?$/;

/** The rows on screen, in display order. */
export function listRows(root: ParentNode = document): ListRow[] {
	const main = root.querySelector('main') ?? root;
	const rows: ListRow[] = [];
	const seen = new Set<string>();
	for (const link of main.querySelectorAll<HTMLAnchorElement>('a[href]')) {
		const match = THREAD_PATH.exec(new URL(link.href, location.href).pathname);
		if (!match) continue;
		const id = decodeURIComponent(match[1]);
		if (seen.has(id)) continue;
		seen.add(id);
		const el = link.closest('li') ?? link.parentElement ?? link;
		rows.push({ id, el, link });
	}
	return rows;
}

let cursorId: string | null = null;
let cursorIndex = -1;

/** The row under the cursor, or null when there is none (yet, or any more). */
export function cursorRow(rows = listRows()): ListRow | null {
	if (cursorId === null) return null;
	return rows.find((r) => r.id === cursorId) ?? null;
}

/**
 * Puts the cursor on `id`, marks it, scrolls it into view and, with `focus`,
 * moves keyboard focus to its link (so a screen reader reads the row, and
 * Enter opens it natively).
 */
export function setCursor(id: string | null, options: { focus?: boolean } = {}): ListRow | null {
	const rows = listRows();
	for (const row of rows) if (row.id !== id) row.el.removeAttribute(CURSOR_ATTR);
	cursorId = id;
	const row = id === null ? null : (rows.find((r) => r.id === id) ?? null);
	cursorIndex = row ? rows.indexOf(row) : -1;
	if (!row) return null;
	row.el.setAttribute(CURSOR_ATTR, '');
	if (options.focus) row.link.focus({ preventScroll: true });
	row.el.scrollIntoView({ block: 'nearest' });
	return row;
}

/** `j` (+1) / `k` (-1). With no cursor yet, either lands on the first row. */
export function moveCursor(step: 1 | -1): ListRow | null {
	const rows = listRows();
	if (rows.length === 0) return null;
	const current = cursorRow(rows);
	let index: number;
	if (current) index = rows.indexOf(current) + step;
	else if (cursorIndex >= 0)
		index = cursorIndex + (step === 1 ? 0 : -1); // its row left the list
	else index = 0;
	index = Math.max(0, Math.min(rows.length - 1, index));
	return setCursor(rows[index].id, { focus: true });
}

/**
 * After an action removed the cursor's row (archive, trash), put the cursor
 * on whatever now sits where it was, the way Gmail moves on to the next mail.
 */
export function settleCursor(): void {
	const rows = listRows();
	if (cursorId === null || rows.some((r) => r.id === cursorId)) return;
	if (rows.length === 0 || cursorIndex < 0) {
		setCursor(null);
		return;
	}
	setCursor(rows[Math.min(cursorIndex, rows.length - 1)].id, { focus: true });
}

/** Forgets the cursor (a new list: another mailbox, a new search). */
export function clearCursor(): void {
	cursorId = null;
	cursorIndex = -1;
}

// -- Bulk selection seam ------------------------------------------------------

export interface ListSelection {
	/** Toggle one thread's selection (`x`). */
	toggle: (threadId: string) => void;
	/** The selected thread ids; list actions (`e`, `#`, `s`, Shift+U/I) apply to these when any. */
	selected: () => string[];
}

let selection: ListSelection | null = null;

/**
 * For the bulk-selection feature: hand the shortcuts your selection, from the
 * list page, and call the returned function on destroy.
 *
 *   $effect(() => provideListSelection({ toggle, selected: () => [...ids] }));
 *
 * Until something provides one, `x` falls back to clicking a checkbox in the
 * cursor's row (if the row has one), and list actions apply to the cursor row.
 */
export function provideListSelection(provided: ListSelection): () => void {
	selection = provided;
	return () => {
		if (selection === provided) selection = null;
	};
}

export function listSelection(): ListSelection | null {
	return selection;
}

// -- List order, for j/k on the thread view ---------------------------------

const ORDER_KEY = 'dusk-inbox:list-order';

/** Remembers the list's order as it was when a thread was opened from it. */
export function rememberListOrder(mailboxSearch: string): void {
	try {
		const ids = listRows().map((r) => r.id);
		sessionStorage.setItem(ORDER_KEY, JSON.stringify({ search: mailboxSearch, ids }));
	} catch {
		// Storage off (private mode quota): j/k on the thread view just has no list to walk.
	}
}

/** The thread after (`+1`) or before (`-1`) `id` in the remembered list, or null. */
export function neighborThread(id: string, step: 1 | -1, mailboxSearch: string): string | null {
	try {
		const saved = JSON.parse(sessionStorage.getItem(ORDER_KEY) ?? 'null') as {
			search: string;
			ids: string[];
		} | null;
		if (!saved || saved.search !== mailboxSearch) return null;
		const index = saved.ids.indexOf(id);
		if (index < 0) return null;
		return saved.ids[index + step] ?? null;
	} catch {
		return null;
	}
}
