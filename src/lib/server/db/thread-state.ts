// Thread-level mailbox state (US-M01): star, archive, trash, read/unread and
// delete forever, each over a *list* of thread ids.
//
// Db-handle-first like `emails.ts`, with relative imports only, so the
// verification script drives exactly this code under bare `tsx`. Every function
// takes many ids because the thread page sends one and a later bulk selection
// sends many; neither caller should need its own loop.
//
// None of these touch R2. `deleteThreadsForever` returns the object keys its
// deleted attachment rows pointed at, and the route deletes those objects
// *after* the transaction has committed (`server/inbox/thread-actions.ts`).
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { attachments, emails, threads } from './schema';
import type { SQLiteUpdateSetSource } from 'drizzle-orm/sqlite-core';
import type { Database } from './types';
import { recomputeThreadsIsRead } from './emails';

/** Ids that name a real thread; the rest are silently ignored, so a stale tab can't 500. */
function nonEmpty(threadIds: string[]): boolean {
	return threadIds.length > 0;
}

/** Returns how many of the threads exist (and were therefore updated). */
async function updateThreads(
	db: Database,
	threadIds: string[],
	values: SQLiteUpdateSetSource<typeof threads>
): Promise<number> {
	if (!nonEmpty(threadIds)) return 0;
	const rows = await db
		.update(threads)
		.set(values)
		.where(inArray(threads.id, threadIds))
		.returning({ id: threads.id });
	return rows.length;
}

export function setThreadsStarred(
	db: Database,
	threadIds: string[],
	starred: boolean
): Promise<number> {
	return updateThreads(db, threadIds, { isStarred: starred });
}

/**
 * Archives threads. `coalesce` keeps the *first* archive time on a repeat, so a
 * double-submitted form is a no-op rather than a reshuffle.
 */
export function archiveThreads(
	db: Database,
	threadIds: string[],
	now: Date = new Date()
): Promise<number> {
	return updateThreads(db, threadIds, {
		archivedAt: sql`coalesce(${threads.archivedAt}, ${now.getTime()})`
	});
}

/** Moves archived threads back to the Inbox. Trash state is left alone. */
export function unarchiveThreads(db: Database, threadIds: string[]): Promise<number> {
	return updateThreads(db, threadIds, { archivedAt: null });
}

/**
 * Moves threads to Trash. `archived_at` is deliberately **kept**: Restore then
 * returns an archived thread to the Archive and an inbox thread to the Inbox,
 * which is what makes Undo exact.
 */
export function trashThreads(
	db: Database,
	threadIds: string[],
	now: Date = new Date()
): Promise<number> {
	return updateThreads(db, threadIds, {
		trashedAt: sql`coalesce(${threads.trashedAt}, ${now.getTime()})`
	});
}

export function restoreThreads(db: Database, threadIds: string[]): Promise<number> {
	return updateThreads(db, threadIds, { trashedAt: null });
}

/**
 * Marks threads read: every email read, then the thread flag recomputed — the
 * same two steps as `markThreadRead`, for many threads in one transaction.
 */
export async function markThreadsRead(db: Database, threadIds: string[]): Promise<number> {
	if (!nonEmpty(threadIds)) return 0;
	return db.transaction(async (tx) => {
		await tx
			.update(emails)
			.set({ isRead: true })
			.where(and(inArray(emails.threadId, threadIds), eq(emails.isRead, false)));
		await recomputeThreadsIsRead(tx, threadIds);
		const rows = await tx
			.select({ id: threads.id })
			.from(threads)
			.where(inArray(threads.id, threadIds));
		return rows.length;
	});
}

/**
 * Marks threads unread by marking each one's **newest visible email** unread,
 * then recomputing the thread flag.
 *
 * Not a bare `threads.is_read = false`: that flag is an aggregate of the emails
 * ("every visible message is read") and is recomputed by `markThreadRead`,
 * soft delete and every send, so an assignment would be undone by the next one
 * of those. Flagging the newest message is what a reader means by "unread"
 * (it is the one the list previews) and it keeps the aggregate honest.
 */
export async function markThreadsUnread(db: Database, threadIds: string[]): Promise<number> {
	if (!nonEmpty(threadIds)) return 0;
	return db.transaction(async (tx) => {
		// Spelled out as `"threads"."id"`: drizzle renders a column in a *select
		// field* of a single-table query unqualified (`"id"`), which inside this
		// subquery would bind to `le.id` and silently match nothing.
		const outerId = sql`${sql.identifier('threads')}.${sql.identifier('id')}`;
		const newest = await tx
			.select({
				emailId: sql<string | null>`(
					select le.id from ${emails} le
					where le.thread_id = ${outerId} and le.is_deleted = 0
					order by le.received_at desc, le.id desc
					limit 1
				)`
			})
			.from(threads)
			.where(inArray(threads.id, threadIds));
		const emailIds = newest.map((row) => row.emailId).filter((id): id is string => id !== null);
		if (emailIds.length > 0) {
			await tx.update(emails).set({ isRead: false }).where(inArray(emails.id, emailIds));
		}
		await recomputeThreadsIsRead(tx, threadIds);
		return newest.length;
	});
}

export type DeleteForeverResult = {
	/** Threads actually removed: only ones that were in Trash. */
	deletedThreadIds: string[];
	/**
	 * R2 keys of the deleted attachment rows that **no remaining row** points at,
	 * i.e. the objects that are now safe to delete. The caller deletes them only
	 * after this transaction has committed.
	 */
	orphanedObjectKeys: string[];
};

/**
 * Deletes threads forever: their attachment rows, their emails (soft-deleted
 * ones too) and the thread rows, in that order (FKs), in one transaction.
 *
 * **Only threads in Trash.** `trashed_at is not null` is re-checked inside the
 * transaction rather than trusted from the page, because new mail untrashes a
 * thread (`touchThreadForNewMessage`): a message that arrived after the owner
 * looked at Trash must move its thread out of reach of the purge, not be
 * destroyed unseen. Ids of threads that aren't in Trash are skipped, not an
 * error. Pass `'all-trash'` to empty the whole Trash with the same rule.
 *
 * R2 is not touched here (this module must stay `tsx`-loadable and
 * env-free); deleting objects before the rows commit would leave rows pointing
 * at missing files if the transaction then failed, whereas deleting after can
 * at worst leave an unreferenced object behind, which costs storage, not data.
 */
export async function deleteThreadsForever(
	db: Database,
	threadIds: string[] | 'all-trash'
): Promise<DeleteForeverResult> {
	if (threadIds !== 'all-trash' && !nonEmpty(threadIds)) {
		return { deletedThreadIds: [], orphanedObjectKeys: [] };
	}

	return db.transaction(async (tx) => {
		// Subqueries, not id lists: an emptied Trash can hold more emails than SQLite binds
		// in one statement, so nothing here scales its parameter count with the mail. The
		// only bound ids are the caller's own (at most MAX_THREAD_IDS).
		const targets = () =>
			tx
				.select({ id: threads.id })
				.from(threads)
				.where(
					and(
						isNotNull(threads.trashedAt),
						threadIds === 'all-trash' ? undefined : inArray(threads.id, threadIds)
					)
				);
		const targetEmails = () =>
			tx.select({ id: emails.id }).from(emails).where(inArray(emails.threadId, targets()));

		const removed = await tx
			.delete(attachments)
			.where(inArray(attachments.emailId, targetEmails()))
			.returning({ key: attachments.r2ObjectKey });
		const keys = [...new Set(removed.map((row) => row.key))];
		await tx.delete(emails).where(inArray(emails.threadId, targets()));
		const deleted = await tx
			.delete(threads)
			.where(inArray(threads.id, targets()))
			.returning({ id: threads.id });
		const ids = deleted.map((row) => row.id);

		// Keys are minted per attachment row today, but an object another row
		// still names must survive the purge — check rather than assume, in
		// batches so a large purge stays under the bound-variable limit.
		const used = new Set<string>();
		for (let i = 0; i < keys.length; i += KEY_BATCH) {
			const stillUsed = await tx
				.select({ key: attachments.r2ObjectKey })
				.from(attachments)
				.where(inArray(attachments.r2ObjectKey, keys.slice(i, i + KEY_BATCH)));
			for (const row of stillUsed) used.add(row.key);
		}
		const orphanedObjectKeys = keys.filter((key) => !used.has(key));

		return { deletedThreadIds: ids, orphanedObjectKeys };
	});
}

/** Keys checked per statement when a purge re-checks which objects are still referenced. */
const KEY_BATCH = 500;
