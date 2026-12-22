// Inbox list load (US-F01) and the list's thread actions (US-M01).
//
// Auth for the *load* is already guaranteed by `(app)/+layout.server.ts` — the
// single session choke point for page renders — so the load has no second
// check. The actions are another matter: each one validates the session itself
// (inside `threadActions`), because an action runs before any load.
import { resolve } from '$app/paths';
import type { Actions, PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import {
	INBOX_MAX_LOADED,
	INBOX_PAGE_SIZE,
	countInboxThreads,
	listInboxThreads
} from '$lib/server/db/inbox';
import { bodyPlainText, bodySnippet, recipientLabel, senderLabel } from '$lib/inbox/format';
import { INBOX_FILTER_PARAM, parseInboxFilter } from '$lib/inbox/filter';
import {
	INBOX_SEARCH_PARAM,
	matchSnippet,
	parseInboxQuery,
	parseInboxSearch,
	searchHighlightTerms
} from '$lib/inbox/search';
import { LIST_THROUGH_PARAM, parseListCursor } from '$lib/inbox/params';
import { MAILBOX_PARAM, mailboxSearch, parseMailbox } from '$lib/inbox/mailbox';
import { threadActions } from '$lib/server/inbox/thread-actions';

export const load: PageServerLoad = async ({ url }) => {
	// The URL is the single source of truth for the filter (US-F03), the
	// search query (US-F04/M05) and how far down the list is loaded (US-M05's
	// `?through=`), so a refresh, a back-navigation and a shared link all
	// reproduce the same view. Everything narrows the query server-side (FR-2) —
	// never by hiding rows the client already received.
	const filter = parseInboxFilter(url.searchParams.get(INBOX_FILTER_PARAM));
	const query = parseInboxQuery(url.searchParams.get(INBOX_SEARCH_PARAM));
	const mailbox = parseMailbox(url.searchParams.get(MAILBOX_PARAM));
	const through = parseListCursor(url.searchParams.get(LIST_THROUGH_PARAM));
	const scope = { mailbox, filter, query };

	// "Load more" (US-M05): everything down to the cursor, plus one page after it
	// (one row extra, to know whether there is a page after that). Two calls to
	// the one-query list, in parallel, and the count beside them.
	// The header's "N unread" counts the whole view (mailbox and search), not just the rows
	// loaded so far; under the Read filter nothing shown is unread, so it is 0 without a query.
	const [head, tail, total, unread] = await Promise.all([
		through
			? listInboxThreads(db, { ...scope, through, limit: INBOX_MAX_LOADED })
			: Promise.resolve([]),
		listInboxThreads(db, { ...scope, olderThan: through ?? undefined, limit: INBOX_PAGE_SIZE + 1 }),
		countInboxThreads(db, scope),
		filter === 'read' ? Promise.resolve(0) : countInboxThreads(db, { ...scope, filter: 'unread' })
	]);
	// The list never shows more than `INBOX_MAX_LOADED` rows in all (head and tail
	// together): that is also the most ids one bulk action accepts (`MAX_THREAD_IDS`),
	// so Select all always fits, and the next Load more's head query (limited to the
	// cap) returns every row already on screen. Rows past the cap mean "capped".
	const capped = head.length + tail.length > INBOX_MAX_LOADED;
	// Head and tail are separate reads, so mail arriving between them can move a thread from
	// the tail's range into the head's: keep the head's copy, or the keyed list would get a
	// duplicate id (Svelte throws) and the thread would show twice.
	const inHead = new Set(head.map((row) => row.threadId));
	const rows = [
		...head,
		...tail.slice(0, INBOX_PAGE_SIZE).filter((row) => !inHead.has(row.threadId))
	].slice(0, INBOX_MAX_LOADED);
	const hasMore = !capped && tail.length > INBOX_PAGE_SIZE;

	const search = parseInboxSearch(query);
	const subjectTerms = searchHighlightTerms(search, 'subject');
	const snippetTerms = searchHighlightTerms(search, 'snippet');

	// The snippet is derived server-side so the (potentially large) HTML body
	// never has to cross the wire just to render one preview line. Under a
	// search it is moved to the first hit in the body, if there is one.
	return {
		mailbox,
		filter,
		query,
		total,
		unread,
		pageSize: INBOX_PAGE_SIZE,
		hasMore,
		capped,
		highlight: { subject: subjectTerms, snippet: snippetTerms },
		threads: rows.map((row) => {
			const snippet = bodySnippet(row.bodyText, row.bodyHtml);
			return {
				id: row.threadId,
				subject: row.subject,
				sender: senderLabel(row.fromName, row.fromEmail),
				senderEmail: row.fromEmail,
				// Mail the owner sent shows who it went to, not the owner (US-M06).
				recipient: row.direction === 'outbound' ? recipientLabel(row.toEmails) : '',
				recipients: row.direction === 'outbound' ? row.toEmails.join(', ') : '',
				snippet:
					snippetTerms.length === 0
						? snippet
						: matchSnippet(bodyPlainText(row.bodyText, row.bodyHtml), snippetTerms, snippet),
				messageCount: row.messageCount,
				isRead: row.isRead,
				isStarred: row.isStarred,
				isArchived: row.isArchived,
				isTrashed: row.isTrashed,
				lastMessageAt: row.lastMessageAt
			};
		})
	};
};

/**
 * The list's thread actions (US-M01): `?/star`, `?/archive`, … and `?/emptyTrash`.
 * The forms put the list's own params in the action URL (`threadActionSearch`),
 * so the redirect lands back on the same mailbox, filter and search. Emptying
 * the trash lands on Trash whatever the URL said.
 */
export const actions = threadActions((op, { url }) => {
	if (op === 'emptyTrash') return `${resolve('/(app)/inbox')}${mailboxSearch('trash')}`;
	const params = new URLSearchParams(url.searchParams);
	for (const key of [...params.keys()]) if (key.startsWith('/')) params.delete(key);
	const search = params.toString();
	return `${resolve('/(app)/inbox')}${search === '' ? '' : `?${search}`}`;
}) satisfies Actions;
