// The live inbox's change probe (US-M08): what `GET /api/mail/pulse` answers
// every ~30s while a tab is visible.
//
// Deliberately **one** small statement (scalar subqueries over indexes), because
// it runs on a timer for as long as the app is open, on a serverless function
// against a remote database. Db-handle-first and relative imports, like
// `inbox.ts`, so the standalone `tsx` verification script can drive it.
import { and, eq, sql } from 'drizzle-orm';
import { emails, threads } from './schema';
import type { Database } from './types';
import { mailboxCondition } from './inbox';
import { senderLabel } from '../../inbox/format';
import type { MailPulse } from '../../inbox/pulse';

type PulseRow = {
	inbox_unread: number;
	last_activity: number | null;
	new_count: number;
	thread_visible: number;
	rid: number | null;
	thread_id: string | null;
	from_name: string | null;
	from_email: string | null;
};

/**
 * The current state of the mailbox, cheaply.
 *
 * - `inboxUnread` is the shell's count, built from the **same** `mailboxCondition`
 *   and visible-email rule as `mailboxCounts`, so the badge, the title, the
 *   favicon and the nav can't disagree (the verify script checks they match).
 * - `cursor` is the `created_at` (server insert time, ms) of the newest visible
 *   **inbound** email, so "newer than what the tab last saw" is
 *   `created_at > since`, with no trust in the sender's `Date:` header. Not
 *   `rowid`: `emails` has no AUTOINCREMENT, so SQLite reuses the highest rowid
 *   once that row is deleted (Delete forever, Empty trash), and the next arrival
 *   would compare equal to an old cursor and go unannounced. Two arrivals in the
 *   same millisecond can still share a cursor; the list itself refreshes anyway,
 *   because `marker` follows `last_message_at`. `since` absent (a tab's first
 *   poll) answers `newCount: 0`: the baseline.
 * - `threadVisible` is the visible message count of `threadId` (the thread the
 *   tab has open), for the "new message in this conversation" notice.
 * - `marker` changes whenever any of those, or the newest activity on any
 *   thread (sent mail included), changes. The client compares markers, never
 *   the parts.
 */
export async function mailPulse(
	db: Database,
	options: { since?: number | null; threadId?: string | null } = {}
): Promise<MailPulse> {
	const since = options.since ?? Number.MAX_SAFE_INTEGER;
	const threadId = options.threadId ?? '';

	// Mirrors `mailboxCounts` (inbox.ts) term for term.
	const unread = db
		.select({ n: sql<number>`count(*)` })
		.from(threads)
		.where(
			and(
				mailboxCondition('inbox'),
				eq(threads.isRead, false),
				sql`exists (
					select 1 from ${emails} ve
					where ve.thread_id = ${threads.id} and ve.is_deleted = 0
				)`
			)
		);

	const row = await db.get<PulseRow>(sql`
		select
			(${unread}) as inbox_unread,
			(select max(last_message_at) from threads) as last_activity,
			(select count(*) from emails
				where created_at > ${since} and direction = 'inbound' and is_deleted = 0) as new_count,
			(select count(*) from emails
				where thread_id = ${threadId} and is_deleted = 0) as thread_visible,
			l.rid as rid, l.thread_id as thread_id, l.from_name as from_name, l.from_email as from_email
		from (select 1) as one
		left join (
			select created_at as rid, thread_id, from_name, from_email from emails
			where direction = 'inbound' and is_deleted = 0
			order by created_at desc, rowid desc limit 1
		) as l on 1 = 1
	`);

	const inboxUnread = Number(row?.inbox_unread ?? 0);
	// Rounded **up** to a whole ms: `created_at`'s SQL default (`unixepoch('subsec') * 1000`)
	// can store a fraction, which `parsePulseSince` (digits only) would refuse, leaving the
	// tab on "first poll" forever. Up, not down, so `created_at > since` doesn't count the
	// cursor's own email as new again (index-friendly: no expression on the column).
	const cursor = row?.rid == null ? 0 : Math.ceil(Number(row.rid));
	const threadVisible = Number(row?.thread_visible ?? 0);
	const lastActivity = row?.last_activity == null ? 0 : Number(row.last_activity);

	return {
		marker: `${lastActivity}.${inboxUnread}.${cursor}.${threadVisible}`,
		inboxUnread,
		cursor,
		newCount: Number(row?.new_count ?? 0),
		latest:
			row?.thread_id && row.from_email
				? { threadId: row.thread_id, sender: senderLabel(row.from_name, row.from_email) }
				: null,
		thread: options.threadId ? { id: options.threadId, visible: threadVisible } : null
	};
}
