// The inbox list query (US-F01, tasks/prd-feature-inbox-list.md).
//
// Db-handle-first like `emails.ts` / `attachments.ts`, so this module never
// pulls in `$env/dynamic/private` and a standalone `tsx` script can drive it.
import { and, desc, eq, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { attachments, emails, threads } from './schema';
import type { Database } from './types';
// Relative, not `$lib/...`: this module is also loaded by the standalone
// `tsx` verification script, which has no Vite alias resolution.
import type { InboxFilter } from '../../inbox/filter';
import type { Mailbox } from '../../inbox/mailbox';
import {
	parseInboxQuery,
	parseInboxSearch,
	searchDateStart,
	type InboxSearch
} from '../../inbox/search';
import type { ListCursor } from '../../inbox/params';

/** How much of each body the list reads (see `listInboxThreads`). HTML gets more room for markup. */
const LIST_BODY_TEXT_CHARS = 4_000;
const LIST_BODY_HTML_CHARS = 16_000;

export type InboxThreadRow = {
	threadId: string;
	/** Normalized (lowercased, `Re:`-stripped) — see the threading notes. */
	threadSubject: string;
	lastMessageAt: Date;
	isRead: boolean;
	isStarred: boolean;
	/** Mailbox state, so a batch's Undo touches only threads the batch changed (US-M06). */
	isArchived: boolean;
	isTrashed: boolean;
	latestEmailId: string;
	/** The latest email's own subject, i.e. the sender's original wording. */
	subject: string;
	fromEmail: string;
	fromName: string | null;
	/** The latest email's direction and recipients: a sent row shows "To:" (US-M06). */
	direction: 'inbound' | 'outbound';
	toEmails: string[];
	bodyText: string | null;
	bodyHtml: string | null;
	receivedAt: Date;
	/** Non-deleted emails in the thread. */
	messageCount: number;
};

/** One page of the list; "Load more" adds another (US-M05). */
export const INBOX_PAGE_SIZE = 50;

/**
 * The most rows "Load more" will put on screen at once (US-M05). Past it the
 * list stops growing and says so; search is the way further back. It bounds
 * what one `?through=` URL can make a single load return.
 */
export const INBOX_MAX_LOADED = 1000;

/**
 * The `LIKE` pattern for a case-insensitive substring search (US-F04).
 *
 * Lowercased here and compared against `lower(column)` rather than relying on
 * SQLite's `LIKE`, whose case-insensitivity is ASCII-only *and* switchable via
 * `PRAGMA case_sensitive_like`. `%`, `_` and the escape character itself are
 * escaped: without that, a query of `%` matches every thread and `_` matches
 * any character, so a user typing punctuation would get silently wrong results.
 * Every use of the returned pattern must carry the matching `escape '\'` clause.
 */
export function inboxSearchLikePattern(query: string): string {
	return `%${query.toLowerCase().replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/**
 * The search predicates (US-F04, operators US-M05), one per parsed term, ANDed
 * by the caller.
 *
 * Runs in SQL, not as a post-filter in JS, because the list is paged — filtering
 * after the limit would search one page rather than the mailbox.
 *
 * Every per-message predicate is an `exists` over the thread's **non-deleted**
 * emails, so a reply from someone the search names matches even when the
 * thread's newest message is from somebody else, and a soft-deleted email can't
 * pull a thread into the results with nothing on screen to explain the match.
 * Each term is its own `exists`: two terms may be satisfied by two different
 * messages of the same thread (the list shows threads, so a thread is the unit).
 *
 * `threads.subject` is the *normalized* subject (lowercased, `Re:`-stripped —
 * see the threading notes), which is why "invoice" finds "Re: Invoice #4"; each
 * message's own subject is searched too.
 *
 * A bare word searches subject, sender, To/Cc and the body. The body is
 * `body_text` when the message has one and `body_html` otherwise (the same
 * choice `bodyPlainText` makes), so an HTML-only message is searched in its
 * markup: a word that only appears in a tag or attribute can match. Bcc is not
 * searched by bare words.
 */
function inboxSearchConditions(search: InboxSearch): SQL[] {
	const conditions: SQL[] = [];
	const visible = (predicate: SQL) => sql`exists (
		select 1 from ${emails} se
		where se.thread_id = ${threads.id}
			and se.is_deleted = 0
			and (${predicate})
	)`;
	const like = (expression: SQL, pattern: string) =>
		sql`lower(${expression}) like ${pattern} escape '\\'`;

	for (const term of search.text) {
		const pattern = inboxSearchLikePattern(term);
		conditions.push(
			or(
				like(sql`${threads.subject}`, pattern),
				visible(
					sql.join(
						[
							like(sql`se.subject`, pattern),
							like(sql`se.from_email`, pattern),
							like(sql`coalesce(se.from_name, '')`, pattern),
							like(sql`se.to_emails`, pattern),
							like(sql`coalesce(se.cc_emails, '')`, pattern),
							like(
								sql`case when trim(coalesce(se.body_text, '')) <> '' then se.body_text else coalesce(se.body_html, '') end`,
								pattern
							)
						],
						sql` or `
					)
				)
			)!
		);
	}
	for (const term of search.from) {
		const pattern = inboxSearchLikePattern(term);
		conditions.push(
			visible(
				sql`${like(sql`se.from_email`, pattern)} or ${like(sql`coalesce(se.from_name, '')`, pattern)}`
			)
		);
	}
	for (const term of search.to) {
		const pattern = inboxSearchLikePattern(term);
		conditions.push(
			visible(
				sql`${like(sql`se.to_emails`, pattern)} or ${like(sql`coalesce(se.cc_emails, '')`, pattern)}`
			)
		);
	}
	for (const term of search.subject) {
		const pattern = inboxSearchLikePattern(term);
		conditions.push(
			or(like(sql`${threads.subject}`, pattern), visible(like(sql`se.subject`, pattern)))!
		);
	}
	if (search.hasAttachment) {
		conditions.push(sql`exists (
			select 1 from ${attachments} sa
			inner join ${emails} sae on sae.id = sa.email_id
			where sae.thread_id = ${threads.id} and sae.is_deleted = 0
		)`);
	}
	if (search.read !== null) conditions.push(eq(threads.isRead, search.read === 'read'));
	if (search.starred) conditions.push(eq(threads.isStarred, true));
	if (search.before !== null || search.after !== null) {
		// One `exists`, so `after:` and `before:` together mean one message inside
		// the range, not one message after it and another before it.
		const bounds: SQL[] = [];
		if (search.after !== null) bounds.push(sql`se.received_at >= ${searchDateStart(search.after)}`);
		if (search.before !== null) {
			bounds.push(sql`se.received_at < ${searchDateStart(search.before)}`);
		}
		conditions.push(visible(sql.join(bounds, sql` and `)));
	}
	return conditions;
}

/**
 * What each mailbox contains (US-M01), as a predicate on `threads` — the single
 * definition, used by the list and by `mailboxCounts`.
 *
 * - **Inbox**: neither archived nor trashed. Outbound-only threads (a fresh
 *   compose) are included, as the list always has been; the mailbox is a
 *   thread state, not a direction.
 * - **Starred**: starred and not trashed (archived ones included).
 * - **Sent**: has at least one *visible* outbound email, not trashed. Visible,
 *   so a soft-deleted sent message can't keep a thread in Sent with nothing on
 *   screen to explain it — the same rule as the search's sender `exists`.
 * - **Archive**: archived and not trashed.
 * - **Trash**: trashed, whatever else is true of it.
 *
 * Trash wins everywhere: a trashed thread appears only in Trash.
 */
export function mailboxCondition(mailbox: Mailbox): SQL {
	switch (mailbox) {
		case 'starred':
			return and(eq(threads.isStarred, true), isNull(threads.trashedAt))!;
		case 'sent':
			return and(
				isNull(threads.trashedAt),
				sql`exists (
					select 1 from ${emails} oe
					where oe.thread_id = ${threads.id}
						and oe.direction = 'outbound'
						and oe.is_deleted = 0
				)`
			)!;
		case 'archive':
			return and(isNotNull(threads.archivedAt), isNull(threads.trashedAt))!;
		case 'trash':
			return isNotNull(threads.trashedAt);
		default:
			return and(isNull(threads.archivedAt), isNull(threads.trashedAt))!;
	}
}

/**
 * Counts for the shell's mailbox nav, in one query. Only the Inbox's unread
 * count today; an object so a later Drafts count is a field, not a new call.
 *
 * "Unread" uses the list's own definitions — `threads.is_read` and the
 * visible-email rule — so the nav and the list can't disagree: a thread whose
 * every email is soft-deleted is not counted, because the list doesn't show it.
 */
export async function mailboxCounts(db: Database): Promise<{ inboxUnread: number }> {
	const [row] = await db
		.select({ inboxUnread: sql<number>`count(*)` })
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
	return { inboxUnread: row?.inboxUnread ?? 0 };
}

/** What narrows the list: the mailbox shown, the read filter and the `?q=` search. */
export type InboxListScope = { mailbox?: Mailbox; filter?: InboxFilter; query?: string };

/**
 * The `where` for a list scope: mailbox, filter and search in one place, so the
 * list and its count can't disagree.
 *
 * An `in:` operator replaces the mailbox the page is showing (`in:anywhere`
 * drops the mailbox condition, Trash included). `is:read` / `is:unread`
 * combine with the filter tabs (both apply; contradicting them finds nothing).
 * The query is run through `parseInboxQuery` here as well as in the load, so a
 * caller that forgets can't hand this a whitespace-only string and get a
 * `%%`-matches-everything search.
 */
function inboxScopeCondition(scope: InboxListScope): SQL | undefined {
	const search = parseInboxSearch(parseInboxQuery(scope.query));
	const mailbox = search.mailbox ?? scope.mailbox ?? 'inbox';
	const filter = scope.filter ?? 'all';
	return and(
		mailbox === 'anywhere' ? undefined : mailboxCondition(mailbox),
		filter === 'all' ? undefined : eq(threads.isRead, filter === 'read'),
		...inboxSearchConditions(search)
	);
}

/**
 * Each thread's latest non-deleted email, as a scalar subquery the list joins
 * to. `received_at` is the sort key, with `id` as a deterministic tie-breaker so
 * two emails carrying the identical header timestamp can't make the preview
 * flip between page loads.
 */
const latestVisibleEmailId = () => sql<string>`(
	select le.id from ${emails} le
	where le.thread_id = ${threads.id} and le.is_deleted = 0
	order by le.received_at desc, le.id desc
	limit 1
)`;

/**
 * Threads for the inbox list, newest activity first, one row per thread.
 *
 * Deliberately **one** query (FR-1): the preview columns come from a correlated
 * subquery picking each thread's latest non-deleted email, not from a second
 * round trip per row. `emails_thread_id_idx` covers that lookup.
 *
 * That join is an INNER join on purpose — it is also what implements the
 * soft-delete rule. A thread whose every member email has `is_deleted = 1` has
 * no row to join to and therefore drops out of the list entirely, without a
 * separate `NOT EXISTS` clause that could drift away from the preview's own
 * definition of "visible email".
 *
 * `filter` (US-F03) narrows to threads by read state. It filters on
 * `threads.is_read` — the thread-level flag, which per the Data Model PRD means
 * "every message in the thread is read" — rather than on the previewed email's
 * own `is_read`, so a thread with one unread message among several still counts
 * as unread here exactly as it does in the list's unread styling.
 *
 * `query` (US-F04, operators US-M05) is parsed by `parseInboxSearch` and every
 * term becomes one more predicate in the same `where` (`inboxScopeCondition`).
 *
 * `mailbox` (US-M01) picks the mailbox (`mailboxCondition`), default Inbox,
 * unless the query carries `in:`.
 *
 * Keyset paging (US-M05), on the list's own `last_message_at desc, id desc`
 * order: `olderThan` returns only rows strictly after that cursor, `through`
 * only rows up to and including it. Values, not row lookups, so a cursor still
 * works after its thread was archived or deleted.
 */
export async function listInboxThreads(
	db: Database,
	options: InboxListScope & { limit?: number; olderThan?: ListCursor; through?: ListCursor } = {}
): Promise<InboxThreadRow[]> {
	const limit = options.limit ?? INBOX_PAGE_SIZE;
	const { olderThan, through } = options;

	const rows = await db
		.select({
			threadId: threads.id,
			threadSubject: threads.subject,
			lastMessageAt: threads.lastMessageAt,
			isRead: threads.isRead,
			isStarred: threads.isStarred,
			isArchived: sql<boolean>`${threads.archivedAt} is not null`.mapWith(Boolean),
			isTrashed: sql<boolean>`${threads.trashedAt} is not null`.mapWith(Boolean),
			latestEmailId: emails.id,
			subject: emails.subject,
			fromEmail: emails.fromEmail,
			fromName: emails.fromName,
			direction: emails.direction,
			toEmails: emails.toEmails,
			// Only the head of each body: a row needs a one-line snippet (or a search hit's
			// neighbourhood), and a loaded list can hold INBOX_MAX_LOADED rows, so full
			// bodies (an HTML newsletter is hundreds of KB) would make one page load pull
			// and parse hundreds of MB. A hit past the head falls back to the plain snippet.
			bodyText: sql<string | null>`substr(${emails.bodyText}, 1, ${LIST_BODY_TEXT_CHARS})`,
			bodyHtml: sql<string | null>`substr(${emails.bodyHtml}, 1, ${LIST_BODY_HTML_CHARS})`,
			receivedAt: emails.receivedAt,
			messageCount: sql<number>`(
				select count(*) from ${emails} ce
				where ce.thread_id = ${threads.id} and ce.is_deleted = 0
			)`
		})
		.from(threads)
		.innerJoin(emails, eq(emails.id, latestVisibleEmailId()))
		.where(
			and(
				inboxScopeCondition(options),
				olderThan
					? sql`(${threads.lastMessageAt} < ${olderThan.lastMessageAt} or (${threads.lastMessageAt} = ${olderThan.lastMessageAt} and ${threads.id} < ${olderThan.id}))`
					: undefined,
				through
					? sql`(${threads.lastMessageAt} > ${through.lastMessageAt} or (${threads.lastMessageAt} = ${through.lastMessageAt} and ${threads.id} >= ${through.id}))`
					: undefined
			)
		)
		.orderBy(desc(threads.lastMessageAt), desc(threads.id))
		.limit(limit);

	return rows;
}

/**
 * How many threads the list scope holds in all, for "N results" and "50 of N".
 * The same `where` and the same inner join as `listInboxThreads`, so a thread
 * the list can't show (every email soft-deleted) isn't counted either.
 */
export async function countInboxThreads(db: Database, scope: InboxListScope = {}): Promise<number> {
	const [row] = await db
		.select({ total: sql<number>`count(*)` })
		.from(threads)
		.innerJoin(emails, eq(emails.id, latestVisibleEmailId()))
		.where(inboxScopeCondition(scope));
	return row?.total ?? 0;
}
