// Form-action handlers for thread actions (US-M01), shared by every route that
// offers them: the list (`inbox/+page.server.ts`) and the thread page
// (`inbox/[threadId]/+page.server.ts`). Each route decides only where the
// browser goes afterwards; parsing, auth and the mutation itself live here once.
//
// Server-only (imports the `db` singleton and R2).
import { error, redirect, type Cookies } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { validateSession } from '$lib/server/auth/session';
import {
	archiveThreads,
	deleteThreadsForever,
	markThreadsRead,
	markThreadsUnread,
	restoreThreads,
	setThreadsStarred,
	trashThreads,
	unarchiveThreads
} from '$lib/server/db/thread-state';
import { deleteFromR2 } from '$lib/server/r2';
import { INBOX_FILTER_PARAM, parseInboxFilter } from '$lib/inbox/filter';
import { INBOX_SEARCH_PARAM } from '$lib/inbox/search';
import { MAX_THREAD_IDS, THREAD_ID_FIELD, THREAD_OPS, type ThreadOp } from '$lib/inbox/thread-ops';

type ActionEvent = {
	cookies: Cookies;
	request: Request;
	url: URL;
	params: Partial<Record<string, string>>;
};

/**
 * Where the browser goes after `op` succeeds. Returned as a 303 target, so it
 * must be an app path built with `resolve()` by the route.
 */
export type ThreadActionDestination = (
	op: ThreadOp | 'emptyTrash',
	event: { url: URL; params: Partial<Record<string, string>> }
) => string;

/**
 * **Every handler validates the session itself** (`CLAUDE.md`'s cross-cutting
 * rule): SvelteKit runs an action before any `load`, so the `(app)` layout's
 * check would only redirect an anonymous caller *after* the mutation. 401, not
 * a redirect, as `deleteMessage` answers.
 */
async function requireSession(cookies: Cookies) {
	const session = await validateSession(db, cookies);
	if (!session) error(401, 'Not authenticated');
}

function readThreadIds(form: FormData): string[] {
	const ids = [
		...new Set(
			form
				.getAll(THREAD_ID_FIELD)
				.filter((v): v is string => typeof v === 'string' && v !== '' && v.length <= 64)
		)
	];
	if (ids.length === 0) error(400, 'Missing thread id');
	if (ids.length > MAX_THREAD_IDS) error(400, 'Too many threads');
	return ids;
}

/**
 * Deletes R2 objects whose rows are already gone. Best-effort and after the
 * commit (see `deleteThreadsForever`): a failure leaves an unreferenced object,
 * which is logged by key (never by filename — that is user content) and costs
 * storage only.
 */
async function deleteObjects(keys: string[]) {
	for (const key of keys) {
		try {
			await deleteFromR2(key);
		} catch (err) {
			console.error(`R2 delete failed after purge (key ${key}):`, err);
		}
	}
}

/** Runs one op on a list of threads. Exported for a later bulk/keyboard caller. */
export async function applyThreadOp(op: ThreadOp, ids: string[]): Promise<number> {
	switch (op) {
		case 'star':
			return setThreadsStarred(db, ids, true);
		case 'unstar':
			return setThreadsStarred(db, ids, false);
		case 'archive':
			return archiveThreads(db, ids);
		case 'unarchive':
			return unarchiveThreads(db, ids);
		case 'trash':
			return trashThreads(db, ids);
		case 'restore':
			return restoreThreads(db, ids);
		case 'markRead':
			return markThreadsRead(db, ids);
		case 'markUnread':
			return markThreadsUnread(db, ids);
		case 'deleteForever': {
			const result = await deleteThreadsForever(db, ids);
			await deleteObjects(result.orphanedObjectKeys);
			return result.deletedThreadIds.length;
		}
	}
}

/**
 * The actions map for a route: one named action per op, plus `emptyTrash`.
 *
 * Every action ends in a **303** (so a refresh never re-posts, and the action's
 * own `?/op` URL never stays in the address bar — the reason `deleteMessage`
 * redirects too). The enhanced forms build their toast from what they
 * submitted, not from returned data, so no-JS and JS take the same server path.
 *
 * `deleteForever` and `emptyTrash` also require `confirm=yes` in the body: the
 * confirmation step in the UI is the only thing between a click and data loss,
 * so a POST that skipped it is refused rather than obeyed.
 */
export function threadActions(destination: ThreadActionDestination) {
	const handler = (op: ThreadOp) => async (event: ActionEvent) => {
		await requireSession(event.cookies);
		const form = await event.request.formData();
		const ids = readThreadIds(form);
		if (op === 'deleteForever' && form.get('confirm') !== 'yes') {
			error(400, 'Deleting forever needs confirmation');
		}
		await applyThreadOp(op, ids);
		redirect(303, destination(op, event));
	};

	const actions = Object.fromEntries(THREAD_OPS.map((op) => [op, handler(op)])) as Record<
		ThreadOp,
		(event: ActionEvent) => Promise<never>
	>;

	return {
		...actions,
		emptyTrash: async (event: ActionEvent) => {
			await requireSession(event.cookies);
			const form = await event.request.formData();
			if (form.get('confirm') !== 'yes') error(400, 'Emptying the trash needs confirmation');
			// Only from the whole Trash: under a search or filter the owner sees a subset,
			// and "Empty trash" would purge threads they never saw (the page hides it there).
			const params = event.url.searchParams;
			if (
				params.get(INBOX_SEARCH_PARAM)?.trim() ||
				parseInboxFilter(params.get(INBOX_FILTER_PARAM)) !== 'all'
			) {
				error(400, 'Clear the search and filter to empty the trash');
			}
			const result = await deleteThreadsForever(db, 'all-trash');
			await deleteObjects(result.orphanedObjectKeys);
			redirect(303, destination('emptyTrash', event));
		}
	};
}
