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

/** More than this in one POST is refused: a bulk action is one screen of rows, not the mailbox. */
export const MAX_THREAD_IDS = 500;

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
export function threadActionSearch(op: ThreadOp | 'emptyTrash', current: URLSearchParams): string {
	const rest = new URLSearchParams(current);
	// A stale action key from a previous POST URL must not ride along.
	for (const key of [...rest.keys()]) if (key.startsWith('/')) rest.delete(key);
	const tail = rest.toString();
	return `?/${op}${tail === '' ? '' : `&${tail}`}`;
}
