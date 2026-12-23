// The inbox subject/sender search (US-F04, tasks/prd-feature-inbox-list.md).
//
// Pure like `filter.ts` — no env, no db, no DOM — so the server load, the
// Svelte components and the standalone `tsx` verification script all agree on
// what a `?q=` value means.
import { OWNER_TIME_ZONE } from './format';
import { withListParam } from './params';

/** The query-param name the search lives under (FR-3: `?filter=unread&q=…`). */
export const INBOX_SEARCH_PARAM = 'q';

/**
 * Longest query the list will run.
 *
 * The value reaches a `LIKE` pattern, so a caller could otherwise hand the
 * database an arbitrarily long string from a bookmarkable URL. Anything past
 * this is a mistake or an attack, not a search — and truncating rather than
 * erroring keeps a hand-edited URL from breaking the inbox, same reasoning as
 * `parseInboxFilter`'s fallback.
 */
export const MAX_INBOX_QUERY_LENGTH = 200;

/**
 * Narrows an untrusted `?q=` value to the query the list will actually run.
 *
 * Leading/trailing whitespace is dropped and internal runs collapsed, so
 * `"  invoice   #4 "` and `"invoice #4"` are the same search. An absent or
 * whitespace-only param normalizes to `''`, which every consumer reads as
 * "no search" — the empty string is the one value that must never reach the
 * query, or the list would filter on `%%` and look unfiltered while claiming
 * to be filtered.
 */
export function parseInboxQuery(value: string | null | undefined): string {
	return (value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_INBOX_QUERY_LENGTH);
}

/**
 * The `search` string for a link/submit that sets the query, preserving the
 * filter and any other param (FR-3). An empty query drops `?q=` entirely.
 */
export function inboxSearchSearch(current: URLSearchParams, query: string): string {
	return withListParam(current, INBOX_SEARCH_PARAM, parseInboxQuery(query));
}

// ---------------------------------------------------------------------------
// Search operators (US-M05)
// ---------------------------------------------------------------------------

/** Where an `in:` operator points: a mailbox, or every thread including Trash. */
export const SEARCH_MAILBOXES = [
	'inbox',
	'starred',
	'sent',
	'archive',
	'trash',
	'anywhere'
] as const;

export type SearchMailbox = (typeof SEARCH_MAILBOXES)[number];

/**
 * A parsed `?q=` value. Every list is ANDed: each term must match somewhere in
 * the thread, but two terms may match two different messages of it (a thread
 * is what the list shows, so a thread is what has to match).
 *
 * Text values keep the owner's own casing (the highlighter shows what they
 * typed); the SQL lowercases them.
 */
export type InboxSearch = {
	/** Bare words and quoted phrases: subject, sender, recipients and body. */
	text: string[];
	/** `from:` — sender address or display name. */
	from: string[];
	/** `to:` — a To or Cc address. */
	to: string[];
	/** `subject:` — the thread's or any of its messages' subject. */
	subject: string[];
	/** `has:attachment` — a visible message carries an attachment. */
	hasAttachment: boolean;
	/** `is:unread` / `is:read` (the last one typed wins). */
	read: 'read' | 'unread' | null;
	/** `is:starred`. */
	starred: boolean;
	/** `in:<mailbox>`: overrides the mailbox the list is showing (`anywhere` = no mailbox). */
	mailbox: SearchMailbox | null;
	/** `before:YYYY-MM-DD` — a message received before the start of that day (the owner's). */
	before: string | null;
	/** `after:YYYY-MM-DD` — a message received on or after that day (the owner's). */
	after: string | null;
};

/**
 * The operators the hint under the search box lists, in that order. `insert` is
 * what choosing one types into the box: the key alone when it needs a value.
 */
export const SEARCH_OPERATORS = [
	{ key: 'from:', example: 'ana', insert: 'from:', meaning: 'sender address or name' },
	{ key: 'to:', example: 'billing@', insert: 'to:', meaning: 'a To or Cc address' },
	{ key: 'subject:', example: 'invoice', insert: 'subject:', meaning: 'words in the subject' },
	{ key: '"', example: 'exact phrase"', insert: '""', meaning: 'words together, in order' },
	{ key: 'has:', example: 'attachment', insert: 'has:attachment', meaning: 'carries a file' },
	{ key: 'is:', example: 'unread', insert: 'is:unread', meaning: 'or is:read, is:starred' },
	{
		key: 'in:',
		example: 'anywhere',
		insert: 'in:',
		meaning: 'or inbox, starred, sent, archive, trash'
	},
	{ key: 'after:', example: '2026-12-01', insert: 'after:', meaning: 'on or after a day' },
	{ key: 'before:', example: '2026-12-01', insert: 'before:', meaning: 'before a day' }
] as const;

function emptySearch(): InboxSearch {
	return {
		text: [],
		from: [],
		to: [],
		subject: [],
		hasAttachment: false,
		read: null,
		starred: false,
		mailbox: null,
		before: null,
		after: null
	};
}

/**
 * `YYYY-MM-DD` (or Gmail's `YYYY/MM/DD`) to a normalized `YYYY-MM-DD`, or
 * `null` for anything that is not a real calendar day (`2026-02-30` included).
 */
export function parseSearchDate(value: string): string | null {
	const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value);
	if (!match) return null;
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const date = new Date(Date.UTC(year, month - 1, day));
	if (
		date.getUTCFullYear() !== year ||
		date.getUTCMonth() !== month - 1 ||
		date.getUTCDate() !== day
	) {
		return null;
	}
	return date.toISOString().slice(0, 10);
}

const ownerClock = new Intl.DateTimeFormat('en-US', {
	timeZone: OWNER_TIME_ZONE,
	hourCycle: 'h23',
	year: 'numeric',
	month: 'numeric',
	day: 'numeric',
	hour: 'numeric',
	minute: 'numeric',
	second: 'numeric'
});

/** How far the owner's clock is ahead of UTC at an instant, in ms (negative in the Americas). */
function ownerOffset(instant: number): number {
	const parts = ownerClock.formatToParts(instant);
	const get = (type: Intl.DateTimeFormatPartTypes) =>
		Number(parts.find((part) => part.type === type)?.value);
	const wall = Date.UTC(
		get('year'),
		get('month') - 1,
		get('day'),
		get('hour'),
		get('minute'),
		get('second')
	);
	return wall - instant;
}

/**
 * Start of a parsed search day, in unix ms: midnight in `OWNER_TIME_ZONE`, so a
 * search day is the same day the message's own timestamp shows.
 *
 * The offset is read twice because it is wanted at the owner's midnight, not at
 * UTC's, and a daylight-saving change can fall between the two.
 */
export function searchDateStart(day: string): number {
	const utcMidnight = Date.parse(`${day}T00:00:00.000Z`);
	return utcMidnight - ownerOffset(utcMidnight - ownerOffset(utcMidnight));
}

type Token = { key: string | null; value: string; quoted: boolean; raw: string };

/**
 * Splits a query into tokens: bare words, `"quoted phrases"` and
 * `key:value` / `key:"quoted value"`. An unterminated quote runs to the end.
 */
function tokenize(query: string): Token[] {
	const tokens: Token[] = [];
	let i = 0;
	while (i < query.length) {
		if (/\s/.test(query[i])) {
			i++;
			continue;
		}
		const start = i;
		if (query[i] === '"') {
			const close = query.indexOf('"', i + 1);
			const end = close === -1 ? query.length : close;
			tokens.push({
				key: null,
				value: query.slice(i + 1, end),
				quoted: true,
				raw: query.slice(start, Math.min(end + 1, query.length))
			});
			i = end + 1;
			continue;
		}
		const keyMatch = /^([A-Za-z]+):/.exec(query.slice(i));
		if (keyMatch && query[i + keyMatch[0].length] === '"') {
			const open = i + keyMatch[0].length;
			const close = query.indexOf('"', open + 1);
			const end = close === -1 ? query.length : close;
			tokens.push({
				key: keyMatch[1].toLowerCase(),
				value: query.slice(open + 1, end),
				quoted: true,
				raw: query.slice(start, Math.min(end + 1, query.length))
			});
			i = end + 1;
			continue;
		}
		while (i < query.length && !/\s/.test(query[i])) i++;
		const word = query.slice(start, i);
		const colon = word.indexOf(':');
		if (keyMatch && colon === keyMatch[1].length) {
			tokens.push({
				key: keyMatch[1].toLowerCase(),
				value: word.slice(colon + 1),
				quoted: false,
				raw: word
			});
		} else {
			tokens.push({ key: null, value: word, quoted: false, raw: word });
		}
	}
	return tokens;
}

/**
 * Parses a (normalized) `?q=` value into operators and text terms.
 *
 * Anything that isn't a well-formed operator is **text**, as in Gmail:
 * `is:bogus`, `before:yesterday`, `foo:bar` and a bare `from:` all search for
 * that literal string rather than being silently dropped, so a typo shows up as
 * "no results for …" instead of an unexplained unfiltered list.
 */
export function parseInboxSearch(query: string): InboxSearch {
	const search = emptySearch();
	for (const token of tokenize(parseInboxQuery(query))) {
		const value = token.value.trim().replace(/\s+/g, ' ');
		if (token.key === null) {
			if (value !== '') search.text.push(value);
			continue;
		}
		const lower = value.toLowerCase();
		let handled = value !== '';
		if (handled) {
			switch (token.key) {
				case 'from':
					search.from.push(value);
					break;
				case 'to':
					search.to.push(value);
					break;
				case 'subject':
					search.subject.push(value);
					break;
				case 'has':
					if (lower === 'attachment' || lower === 'attachments') search.hasAttachment = true;
					else handled = false;
					break;
				case 'is':
					if (lower === 'unread' || lower === 'read') search.read = lower;
					else if (lower === 'starred') search.starred = true;
					else handled = false;
					break;
				case 'in':
					if ((SEARCH_MAILBOXES as readonly string[]).includes(lower)) {
						search.mailbox = lower as SearchMailbox;
					} else handled = false;
					break;
				case 'before':
				case 'after': {
					const day = parseSearchDate(value);
					if (day === null) handled = false;
					else if (token.key === 'before') search.before = day;
					else search.after = day;
					break;
				}
				default:
					handled = false;
			}
		}
		if (!handled) search.text.push(token.quoted ? token.raw.replace(/"/g, '') : token.raw);
	}
	return search;
}

/** Whether a parsed search narrows anything at all. */
export function isEmptySearch(search: InboxSearch): boolean {
	return (
		search.text.length === 0 &&
		search.from.length === 0 &&
		search.to.length === 0 &&
		search.subject.length === 0 &&
		!search.hasAttachment &&
		search.read === null &&
		!search.starred &&
		search.mailbox === null &&
		search.before === null &&
		search.after === null
	);
}

/**
 * The strings worth highlighting in a row: text terms everywhere, plus
 * `subject:` values in the subject. Longest first, so `invoice` doesn't claim
 * the start of `invoices` before the longer term gets its turn.
 */
export function searchHighlightTerms(search: InboxSearch, field: 'subject' | 'snippet'): string[] {
	const terms = field === 'subject' ? [...search.text, ...search.subject] : [...search.text];
	return [...new Set(terms.map((term) => term.toLowerCase()))].sort((a, b) => b.length - a.length);
}

export type HighlightSegment = { text: string; match: boolean };

/**
 * Cuts `text` into plain and matched runs for the highlighter, case-insensitive.
 * Overlapping matches merge; the concatenated segments always equal `text`.
 */
export function highlightSegments(text: string, terms: readonly string[]): HighlightSegment[] {
	const lower = text.toLowerCase();
	const marked = new Array<boolean>(text.length).fill(false);
	for (const term of terms) {
		const needle = term.toLowerCase();
		if (needle === '') continue;
		let at = lower.indexOf(needle);
		while (at !== -1) {
			for (let j = at; j < at + needle.length; j++) marked[j] = true;
			at = lower.indexOf(needle, at + needle.length);
		}
	}
	const segments: HighlightSegment[] = [];
	for (let i = 0; i < text.length; i++) {
		const last = segments.at(-1);
		if (last && last.match === marked[i]) last.text += text[i];
		else segments.push({ text: text[i], match: marked[i] });
	}
	return segments;
}

/**
 * A preview line that shows the first text-term match in `plain` (the
 * previewed message's body as plain text), instead of always the body's first
 * line: a hit 2,000 characters in would otherwise be invisible in the row.
 * Falls back to `fallback` (the ordinary snippet) when no term matches or the
 * match is already near the start.
 */
export function matchSnippet(
	plain: string,
	terms: readonly string[],
	fallback: string,
	maxLength = 140
): string {
	const collapsed = plain.replace(/\s+/g, ' ').trim();
	const lower = collapsed.toLowerCase();
	let first = -1;
	for (const term of terms) {
		const at = lower.indexOf(term.toLowerCase());
		if (at !== -1 && (first === -1 || at < first)) first = at;
	}
	if (first === -1 || first < maxLength / 2) return fallback;
	// Start a little before the hit, at the next word boundary after that point.
	let start = Math.max(0, first - 24);
	if (start > 0) {
		const space = collapsed.indexOf(' ', start);
		if (space !== -1 && space < first) start = space + 1;
	}
	const window = collapsed.slice(start, start + maxLength);
	return `…${window}${start + maxLength < collapsed.length ? '…' : ''}`;
}
