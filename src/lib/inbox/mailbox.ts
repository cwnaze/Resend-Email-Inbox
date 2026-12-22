// The mailboxes (US-M01): Inbox, Starred, Sent, Archive, Trash.
//
// Pure like `filter.ts` / `search.ts`: no env, no db, no DOM, so the list load,
// the shell nav, the thread page and the `tsx` verification script all read one
// definition of which mailboxes exist and what the URL calls them. What each
// mailbox *contains* is SQL and lives beside the list query
// (`server/db/inbox.ts`'s `mailboxCondition`); this file only names them.
//
// The mailbox is list state in the URL (`/inbox?box=starred`), exactly like
// `?filter=` and `?q=`, and goes through `withListParam` like them. Inbox is the
// default and drops the param, so the plain `/inbox` URL is unchanged.
import { withListParam } from './params';

/** In nav order. A later Drafts mailbox is added here (and to `mailboxCondition`). */
export const MAILBOXES = ['inbox', 'starred', 'sent', 'archive', 'trash'] as const;

export type Mailbox = (typeof MAILBOXES)[number];

export const MAILBOX_PARAM = 'box';

export const DEFAULT_MAILBOX: Mailbox = 'inbox';

/**
 * Narrows an untrusted `?box=` value. Anything unrecognised is the Inbox rather
 * than a 400, for the reason `parseInboxFilter` gives: a stale bookmark should
 * open the mail, not an error.
 */
export function parseMailbox(value: string | null | undefined): Mailbox {
	return MAILBOXES.includes(value as Mailbox) ? (value as Mailbox) : DEFAULT_MAILBOX;
}

export function mailboxLabel(mailbox: Mailbox): string {
	switch (mailbox) {
		case 'starred':
			return 'Starred';
		case 'sent':
			return 'Sent';
		case 'archive':
			return 'Archive';
		case 'trash':
			return 'Trash';
		default:
			return 'Inbox';
	}
}

/** Where `BigAscii` breaks the heading when it has to stack (`STAR` / `RED`). */
export function mailboxHeadingSplit(mailbox: Mailbox): number | undefined {
	switch (mailbox) {
		case 'starred':
			return 4;
		case 'archive':
			return 3;
		default:
			return undefined;
	}
}

/**
 * The `search` string for a link to `mailbox`.
 *
 * Switching mailbox **drops** the search and the read filter: they narrowed the
 * mailbox being left, and carrying "Unread" into Trash would show an empty
 * Trash that isn't empty. A link that *stays* in the mailbox (filter tabs, the
 * search box) keeps `?box=` because it copies the current params.
 */
export function mailboxSearch(mailbox: Mailbox): string {
	return withListParam(
		new URLSearchParams(),
		MAILBOX_PARAM,
		mailbox === DEFAULT_MAILBOX ? null : mailbox
	);
}

/**
 * Each mailbox's empty state, when nothing narrows it. A search or a read
 * filter with no hits has its own copy in the list page, because "Trash is
 * empty" is wrong when trash exists and is merely filtered out.
 */
export function mailboxEmptyCopy(mailbox: Mailbox): { message: string; subCopy: string } {
	switch (mailbox) {
		case 'starred':
			return {
				message: 'Nothing starred',
				subCopy: 'Star a thread to keep it here, wherever it lives.'
			};
		case 'sent':
			return { message: 'Nothing sent yet', subCopy: 'Threads you write in show up here.' };
		case 'archive':
			return {
				message: 'Archive is empty',
				subCopy: 'Archived threads leave the Inbox and wait here.'
			};
		case 'trash':
			return {
				message: 'Trash is empty',
				subCopy: 'Trashed threads stay here until you delete them forever.'
			};
		default:
			return { message: 'Inbox zero', subCopy: 'New mail will show up here.' };
	}
}
