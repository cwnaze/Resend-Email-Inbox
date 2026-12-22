// Inbox list load (US-F01) and the list's thread actions (US-M01).
//
// Auth for the *load* is already guaranteed by `(app)/+layout.server.ts` — the
// single session choke point for page renders — so the load has no second
// check. The actions are another matter: each one validates the session itself
// (inside `threadActions`), because an action runs before any load.
import { resolve } from '$app/paths';
import type { Actions, PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { listInboxThreads } from '$lib/server/db/inbox';
import { bodySnippet, recipientLabel, senderLabel } from '$lib/inbox/format';
import { INBOX_FILTER_PARAM, parseInboxFilter } from '$lib/inbox/filter';
import { INBOX_SEARCH_PARAM, parseInboxQuery } from '$lib/inbox/search';
import { MAILBOX_PARAM, mailboxSearch, parseMailbox } from '$lib/inbox/mailbox';
import { threadActions } from '$lib/server/inbox/thread-actions';

export const load: PageServerLoad = async ({ url }) => {
	// The URL is the single source of truth for the filter (US-F03) and the
	// search query (US-F04), so a refresh, a back-navigation and a shared link
	// all reproduce the same view. Both narrow the query server-side (FR-2) —
	// never by hiding rows the client already received.
	const filter = parseInboxFilter(url.searchParams.get(INBOX_FILTER_PARAM));
	const query = parseInboxQuery(url.searchParams.get(INBOX_SEARCH_PARAM));
	const mailbox = parseMailbox(url.searchParams.get(MAILBOX_PARAM));
	const rows = await listInboxThreads(db, { mailbox, filter, query });

	// The snippet is derived server-side so the (potentially large) HTML body
	// never has to cross the wire just to render one preview line.
	return {
		mailbox,
		filter,
		query,
		threads: rows.map((row) => ({
			id: row.threadId,
			subject: row.subject,
			sender: senderLabel(row.fromName, row.fromEmail),
			senderEmail: row.fromEmail,
			// Mail the owner sent shows who it went to, not the owner (US-M06).
			recipient: row.direction === 'outbound' ? recipientLabel(row.toEmails) : '',
			recipients: row.direction === 'outbound' ? row.toEmails.join(', ') : '',
			snippet: bodySnippet(row.bodyText, row.bodyHtml),
			messageCount: row.messageCount,
			isRead: row.isRead,
			isStarred: row.isStarred,
			lastMessageAt: row.lastMessageAt
		}))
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
