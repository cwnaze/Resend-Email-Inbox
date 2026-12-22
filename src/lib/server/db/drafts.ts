// Drizzle query helpers for the `drafts` table (US-M03).
//
// Db-handle-first like every helper under `server/db/**`, and relative imports
// only, so `verify-outbound-send.mts` can drive it under bare `tsx`.
import { count, desc, eq } from 'drizzle-orm';
import { drafts } from './schema';
import type { Database } from './types';
import type { DraftPayload } from '../../compose/drafts';

export type Draft = typeof drafts.$inferSelect;

/**
 * Writes a draft, creating it on first save and overwriting it after (one
 * statement: `INSERT … ON CONFLICT(id) DO UPDATE`). The id is minted by the
 * compose load before any save, so two saves that race before the first answers
 * still produce one row.
 *
 * `created` is true when this call inserted the row — the page uses it to tell
 * the shell's Drafts count to refresh. Derived from the row itself (a fresh row's
 * `created_at` is this call's `now`), not from a read-before-write that a racing
 * save could invalidate.
 */
/**
 * Upserts a draft. With `existingOnly`, only updates: a draft the page already saved
 * once and whose row is now gone was sent or discarded (perhaps from another tab), and
 * recreating it would put mail that already went out back in Drafts, one click from
 * going out twice. Then answers `{ draft: null, created: false }`.
 */
export async function saveDraft(
	db: Database,
	draft: DraftPayload,
	now: Date = new Date(),
	existingOnly = false
): Promise<{ draft: Draft | null; created: boolean }> {
	const fields = {
		toText: draft.to,
		ccText: draft.cc,
		bccText: draft.bcc,
		subject: draft.subject,
		body: draft.body,
		mode: draft.mode,
		sourceEmailId: draft.sourceEmailId,
		attachments: draft.attachments,
		updatedAt: now
	};
	if (existingOnly) {
		const [updated] = await db
			.update(drafts)
			.set(fields)
			.where(eq(drafts.id, draft.id))
			.returning();
		return { draft: updated ?? null, created: false };
	}
	const [row] = await db
		.insert(drafts)
		.values({ id: draft.id, ...fields, createdAt: now })
		.onConflictDoUpdate({ target: drafts.id, set: fields })
		.returning();
	if (!row) throw new Error(`draft save returned no row for ${draft.id}`);
	return { draft: row, created: row.createdAt.getTime() === now.getTime() };
}

export async function getDraftById(db: Database, id: string): Promise<Draft | undefined> {
	const [row] = await db.select().from(drafts).where(eq(drafts.id, id)).limit(1);
	return row;
}

/** Every draft, most recently edited first — the order the Drafts list shows. */
export async function listDrafts(db: Database): Promise<Draft[]> {
	return db.select().from(drafts).orderBy(desc(drafts.updatedAt));
}

export async function countDrafts(db: Database): Promise<number> {
	const [row] = await db.select({ value: count() }).from(drafts);
	return row?.value ?? 0;
}

/**
 * Deletes a draft and returns what it was, so the caller can sweep the pending
 * R2 objects it was holding. Undefined when there was no such draft (already
 * sent, already discarded, or another tab got there first) — not an error.
 */
export async function deleteDraft(db: Database, id: string): Promise<Draft | undefined> {
	const [row] = await db.delete(drafts).where(eq(drafts.id, id)).returning();
	return row;
}
