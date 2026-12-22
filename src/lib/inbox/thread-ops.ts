// Thread actions (US-M01): what can be done to a thread, by name.
//
// Pure (no env, no db, no DOM). The server action handlers
// (`server/inbox/thread-actions.ts`), the forms that post them and the toast
// that offers Undo all key off these names, so an op added here is one string
// everywhere. Every op takes a **list** of thread ids: the thread page sends one,
// a later bulk selection sends many, and nothing downstream cares which.

export const THREAD_OPS = [
	'star',
	'unstar',
	'archive',
	'unarchive',
	'trash',
	'restore',
	'markRead',
	'markUnread',
	'deleteForever'
] as const;

export type ThreadOp = (typeof THREAD_OPS)[number];

/** The form field every thread action reads its ids from (repeatable). */
export const THREAD_ID_FIELD = 'threadId';

/**
 * More than this in one POST is refused. It must be at least the most rows the list can hold
 * (`INBOX_MAX_LOADED` in server/db/inbox.ts, 1000), since select-all covers every loaded row.
 */
export const MAX_THREAD_IDS = 1000;

/**
 * The op that undoes `op`, or null when there is nothing to undo to.
 * `deleteForever` has no inverse — which is why it is the one op behind a
 * confirmation instead of an Undo.
 */
export function inverseThreadOp(op: ThreadOp): ThreadOp | null {
	switch (op) {
		case 'star':
			return 'unstar';
		case 'unstar':
			return 'star';
		case 'archive':
			return 'unarchive';
		case 'unarchive':
			return 'archive';
		case 'trash':
			return 'restore';
		case 'restore':
			return 'trash';
		case 'markRead':
			return 'markUnread';
		case 'markUnread':
			return 'markRead';
		default:
			return null;
	}
}

/** What the toast says once `op` has been applied to `count` threads. */
export function threadOpMessage(op: ThreadOp, count: number): string {
	const what = count === 1 ? '' : `${count} threads `;
	switch (op) {
		case 'star':
			return count === 1 ? 'Starred.' : `${what}starred.`;
		case 'unstar':
			return count === 1 ? 'Unstarred.' : `${what}unstarred.`;
		case 'archive':
			return count === 1 ? 'Archived.' : `${what}archived.`;
		case 'unarchive':
			return count === 1 ? 'Moved to Inbox.' : `${what}moved to Inbox.`;
		case 'trash':
			return count === 1 ? 'Moved to Trash.' : `${what}moved to Trash.`;
		case 'restore':
			return count === 1 ? 'Restored from Trash.' : `${what}restored from Trash.`;
		case 'markRead':
			return count === 1 ? 'Marked read.' : `${what}marked read.`;
		case 'markUnread':
			return count === 1 ? 'Marked unread.' : `${what}marked unread.`;
		case 'deleteForever':
			return count === 1 ? 'Deleted forever.' : `${what}deleted forever.`;
	}
}

/**
 * The query string of a form action URL for `op`, carrying `current`'s params.
 *
 * A form's `action="?/name"` **replaces** the page's query string (see
 * `CLAUDE.md`), so the mailbox, filter and search the page was showing ride in
 * the action URL — the handler reads them back to redirect to the same view.
 */
export function threadActionSearch(
	op: ThreadOp | 'emptyTrash' | 'deleteMessage',
	current: URLSearchParams
): string {
	const rest = new URLSearchParams(current);
	// A stale action key from a previous POST URL must not ride along.
	for (const key of [...rest.keys()]) if (key.startsWith('/')) rest.delete(key);
	const tail = rest.toString();
	return `?/${op}${tail === '' ? '' : `&${tail}`}`;
}

/**
 * Which "move" ops a list offers in `mailbox` (US-M06), for the row's hover
 * actions and the selection toolbar: Archive becomes Move to Inbox in the
 * Archive, and Trash becomes Restore in Trash (where Archive is not offered:
 * archiving a trashed thread changes nothing the owner can see, since Trash
 * wins). Takes the mailbox as a plain string so this module stays free of
 * imports.
 */
export function moveThreadOps(
	mailbox: string,
	threads: readonly { isArchived: boolean; isTrashed: boolean }[] = []
): { archive: ThreadOp | null; trash: ThreadOp } {
	// The threads' own state wins over the page's mailbox: an `in:` search shows
	// another mailbox's threads (`in:trash`, `in:anywhere`) under `?box=inbox`. Ops
	// follow what every one of them is; a mix gets the ordinary pair, and
	// `threadsChangedBy` then sends each op only to the threads it changes.
	const all = (test: (t: { isArchived: boolean; isTrashed: boolean }) => boolean) =>
		threads.length > 0 && threads.every(test);
	if (all((t) => t.isTrashed)) return { archive: null, trash: 'restore' };
	if (all((t) => t.isArchived)) return { archive: 'unarchive', trash: 'trash' };
	if (threads.length > 0) return { archive: 'archive', trash: 'trash' };
	if (mailbox === 'trash') return { archive: null, trash: 'restore' };
	if (mailbox === 'archive') return { archive: 'unarchive', trash: 'trash' };
	return { archive: 'archive', trash: 'trash' };
}

/** The button word for `op` in the selection toolbar and the row actions. */
export function threadOpLabel(op: ThreadOp): string {
	switch (op) {
		case 'star':
			return 'Star';
		case 'unstar':
			return 'Unstar';
		case 'archive':
			return 'Archive';
		case 'unarchive':
			return 'Move to Inbox';
		case 'trash':
			return 'Trash';
		case 'restore':
			return 'Restore';
		case 'markRead':
			return 'Mark read';
		case 'markUnread':
			return 'Mark unread';
		case 'deleteForever':
			return 'Delete forever';
	}
}

/**
 * Narrows `ids` to the threads `op` would actually change, given what the list
 * knows of each (US-M06). Starring a selection that is half starred sends only
 * the unstarred half, so the batch's Undo unstars exactly those and leaves the
 * ones that were starred before alone; archiving a selection that is partly
 * archived already (possible in Starred or a search) sends only the rest, so Undo
 * doesn't move the others into the Inbox. `deleteForever` passes every id through.
 */
export function threadsChangedBy(
	op: ThreadOp,
	threads: {
		id: string;
		isRead: boolean;
		isStarred: boolean;
		isArchived: boolean;
		isTrashed: boolean;
	}[]
): string[] {
	switch (op) {
		case 'star':
			return threads.filter((t) => !t.isStarred).map((t) => t.id);
		case 'unstar':
			return threads.filter((t) => t.isStarred).map((t) => t.id);
		case 'markRead':
			return threads.filter((t) => !t.isRead).map((t) => t.id);
		case 'markUnread':
			return threads.filter((t) => t.isRead).map((t) => t.id);
		case 'archive':
			return threads.filter((t) => !t.isArchived).map((t) => t.id);
		case 'unarchive':
			return threads.filter((t) => t.isArchived).map((t) => t.id);
		case 'trash':
			return threads.filter((t) => !t.isTrashed).map((t) => t.id);
		case 'restore':
			return threads.filter((t) => t.isTrashed).map((t) => t.id);
		default:
			return threads.map((t) => t.id);
	}
}
