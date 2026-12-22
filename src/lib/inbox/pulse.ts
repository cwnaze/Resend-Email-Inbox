// The live inbox (US-M08), pure half: the pulse's wire shape and the small
// decisions the poller makes, kept free of env, db and DOM so the endpoint, the
// browser module and the verify script share one definition.

/** What `GET /api/mail/pulse` answers. */
export type MailPulse = {
	/** Opaque. Changes whenever anything below, or the newest thread activity, changes. */
	marker: string;
	/** The shell's Inbox unread count (same rule as `mailboxCounts`). */
	inboxUnread: number;
	/** The newest visible inbound email's position; pass it back as `since`. */
	cursor: number;
	/** Visible inbound emails newer than `since` (0 when `since` was not sent). */
	newCount: number;
	/** The newest visible inbound email, for "New mail from …". */
	latest: { threadId: string; sender: string } | null;
	/** The open thread's visible message count, when `thread` was sent. */
	thread: { id: string; visible: number } | null;
};

export const PULSE_PATH = '/api/mail/pulse';

/** Poll every 30s while the tab is visible. */
export const PULSE_INTERVAL_MS = 30_000;
/** Failed polls back off by doubling up to this. */
export const PULSE_MAX_BACKOFF_MS = 5 * 60_000;
/** A focus or visibility poll is skipped if one ran this recently. */
export const PULSE_MIN_GAP_MS = 3_000;

/** The wait before the next poll after `failures` consecutive failures. */
export function pulseDelay(failures: number): number {
	if (failures <= 0) return PULSE_INTERVAL_MS;
	return Math.min(PULSE_MAX_BACKOFF_MS, PULSE_INTERVAL_MS * 2 ** failures);
}

/** `?since=&thread=` for the endpoint; either may be absent. */
export function pulseSearch(since: number | null, threadId: string | null): string {
	const params = new URLSearchParams();
	if (since !== null) params.set('since', String(since));
	if (threadId) params.set('thread', threadId);
	const search = params.toString();
	return search === '' ? '' : `?${search}`;
}

/**
 * Parses the endpoint's `since` param: a non-negative integer cursor, or null
 * for anything else (a garbage value is treated as "first poll", never a 400:
 * the worst case is one poll with no new-mail notice).
 */
export function parsePulseSince(value: string | null): number | null {
	if (value === null || !/^\d{1,15}$/.test(value)) return null;
	return Number(value);
}

/** A thread id is a UUID; anything long or odd is ignored rather than queried. */
export function parsePulseThread(value: string | null): string | null {
	if (value === null || !/^[A-Za-z0-9-]{1,64}$/.test(value)) return null;
	return value;
}

const TITLE_COUNT = /^\(\d+\+?\) /;

/**
 * The document title with the unread count in front, "(3) Inbox", the way mail
 * clients do it. Idempotent: an existing count is replaced, and zero removes it.
 */
export function titleWithUnread(title: string, unread: number): string {
	const base = title.replace(TITLE_COUNT, '');
	if (unread <= 0) return base;
	return `(${unread > 999 ? '999+' : unread}) ${base}`;
}

/** The favicon badge's text: the count, or `9+` past what fits a 16px icon. */
export function faviconBadgeText(unread: number): string {
	return unread > 9 ? '9+' : String(unread);
}

/** The new-mail toast's line. */
export function newMailMessage(count: number, sender: string): string {
	return count <= 1 ? `New mail from ${sender}` : `${count} new messages, latest from ${sender}`;
}

/** "1 new message" / "3 new messages". */
export function newMessagesLabel(count: number): string {
	return `${count} new ${count === 1 ? 'message' : 'messages'}`;
}
