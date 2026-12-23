// Standalone smoke test for the inbox list (US-F01): the pure presentation
// helpers in `$lib/inbox/format.ts`, and `listInboxThreads` against the live
// Turso DB.
//
// Run with:
//   npm run dev:run -- npx tsx src/lib/server/db/verify-inbox-list.mts
// (local database and fakes, US-K01; `node --env-file=.env …` would run it against production)
//
// Same shape as `src/lib/server/inbound/verify-inbound-parse.mts`: the pure half
// runs on fixtures, the query half seeds rows into the live database (there is
// no separate test database), and the `finally` block deletes every seeded row
// in attachments → emails → threads order because the remote connection
// enforces the FKs.
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { eq, inArray, sql } from 'drizzle-orm';
import * as schema from './schema.js';
import { attachments, emails, threads } from './schema.js';
import type { Database } from './types.js';
import {
	getThreadById,
	listThreadEmails,
	markThreadRead,
	softDeleteThreadEmail
} from './emails.js';
import { getThreadAttachment, listAttachmentsForEmails } from './attachments.js';
import { attachmentContentDisposition, downloadContentType } from '../inbox/download.js';
import {
	countInboxThreads,
	inboxSearchLikePattern,
	listInboxThreads,
	mailboxCounts
} from './inbox.js';
import {
	archiveThreads,
	deleteThreadsForever,
	markThreadsRead,
	markThreadsUnread,
	restoreThreads,
	setThreadsStarred,
	trashThreads,
	unarchiveThreads
} from './thread-state.js';
import { touchThreadForNewMessage, touchThreadForSentMessage } from './emails.js';
import { MAILBOXES, mailboxSearch, parseMailbox } from '../../inbox/mailbox.js';
import {
	inverseThreadOp,
	moveThreadOps,
	threadActionSearch,
	threadOpMessage,
	threadsChangedBy
} from '../../inbox/thread-ops.js';
import {
	absoluteTime,
	addressListLabel,
	bodyPlainText,
	bodySnippet,
	formatFileSize,
	htmlToPlainText,
	recipientLabel,
	relativeTime,
	senderLabel
} from '../../inbox/format.js';
import { inboxFilterSearch, parseInboxFilter } from '../../inbox/filter.js';
import {
	highlightSegments,
	inboxSearchSearch,
	isEmptySearch,
	matchSnippet,
	parseInboxQuery,
	parseInboxSearch,
	parseSearchDate,
	searchDateStart,
	searchHighlightTerms
} from '../../inbox/search.js';
import {
	encodeListCursor,
	loadMoreSearch,
	parseListCursor,
	withListParam
} from '../../inbox/params.js';
import { mailPulse } from './pulse.js';
import {
	parsePulseSince,
	parsePulseThread,
	pulseDelay,
	titleWithUnread
} from '../../inbox/pulse.js';
import { BLOCKED_IMAGE_ATTR, buildEmailSrcdoc, restoreBlockedImages } from '../../inbox/srcdoc.js';
import { prepareEmailHtml } from '../inbox/html.js';
import { sanitizeEmailHtml } from '../inbound/sanitize.js';

let failures = 0;
let checks = 0;

function check(label: string, condition: boolean, detail?: unknown) {
	checks++;
	if (condition) {
		console.log(`  ok   ${label}`);
	} else {
		failures++;
		console.log(`  FAIL ${label}`, detail === undefined ? '' : detail);
	}
}

function equal(label: string, actual: unknown, expected: unknown) {
	const same = JSON.stringify(actual) === JSON.stringify(expected);
	check(label, same, same ? undefined : { actual, expected });
}

// ---------------------------------------------------------------------------
// Pure: bodySnippet
// ---------------------------------------------------------------------------

console.log('bodySnippet');
equal('prefers the plain-text body', bodySnippet('Hello there', '<p>ignored</p>'), 'Hello there');
equal(
	'falls back to de-tagged HTML when there is no text body',
	bodySnippet(null, '<p>Hello <strong>there</strong></p>'),
	'Hello there'
);
equal(
	'treats a whitespace-only text body as absent',
	bodySnippet('   \n  ', '<p>From html</p>'),
	'From html'
);
equal('collapses runs of whitespace to single spaces', bodySnippet('a\n\n\tb   c', null), 'a b c');
equal('returns an empty string when there is nothing to preview', bodySnippet(null, null), '');
equal(
	'drops style/script content rather than previewing CSS',
	bodySnippet(null, '<style>p{color:red}</style><p>Body</p>'),
	'Body'
);
equal(
	'decodes the entities a reader would otherwise see literally',
	bodySnippet(null, '<p>Tom &amp; Jerry &lt;3 &nbsp;you</p>'),
	'Tom & Jerry <3 you'
);
equal(
	'inserts a gap where a block element ended',
	bodySnippet(null, '<p>one</p><p>two</p>'),
	'one two'
);
check(
	'truncates at the requested length with an ellipsis',
	bodySnippet('word '.repeat(50), null, 40).length <= 41 &&
		bodySnippet('word '.repeat(50), null, 40).endsWith('…')
);
check('does not truncate mid-word', !/wor…$/.test(bodySnippet('word '.repeat(50), null, 40)));
equal('leaves a body shorter than the limit untouched', bodySnippet('short', null, 40), 'short');

// ---------------------------------------------------------------------------
// Pure: senderLabel + relativeTime
// ---------------------------------------------------------------------------

console.log('senderLabel');
equal('prefers the display name', senderLabel('Ada Lovelace', 'ada@example.com'), 'Ada Lovelace');
equal('falls back to the address', senderLabel(null, 'ada@example.com'), 'ada@example.com');
equal('treats a blank name as absent', senderLabel('   ', 'ada@example.com'), 'ada@example.com');

console.log('relativeTime');
const now = new Date('2026-07-27T12:00:00.000Z');
equal(
	'under a minute reads as now',
	relativeTime(new Date('2026-07-27T11:59:30.000Z'), now),
	'now'
);
equal('minutes', relativeTime(new Date('2026-07-27T11:35:00.000Z'), now), '25m ago');
equal('hours', relativeTime(new Date('2026-07-27T10:00:00.000Z'), now), '2h ago');
equal('days', relativeTime(new Date('2026-07-24T12:00:00.000Z'), now), '3d ago');
check(
	'older than a week falls back to an absolute date',
	/^Jul \d+$/.test(relativeTime(new Date('2026-07-10T12:00:00.000Z'), now))
);
check(
	'a different year keeps the year',
	relativeTime(new Date('2025-03-02T12:00:00.000Z'), now).includes('2025')
);
equal(
	'a future timestamp (clock skew) reads as now, never a negative duration',
	relativeTime(new Date('2026-07-27T12:05:00.000Z'), now),
	'now'
);
equal(
	"an absolute date is the owner's day, not the UTC day",
	relativeTime(new Date('2026-07-11T02:00:00.000Z'), now),
	'Jul 10'
);
equal(
	"the year is the owner's year, not the UTC year",
	relativeTime(new Date('2026-01-01T02:00:00.000Z'), now),
	'Dec 31, 2025'
);

// ---------------------------------------------------------------------------
// Pure: the thread view's formatters (US-G01)
// ---------------------------------------------------------------------------

console.log('htmlToPlainText / bodyPlainText');
equal(
	'keeps a blank line between block elements',
	htmlToPlainText('<p>one</p><p>two</p>'),
	'one\n\ntwo'
);
equal('turns a <br> into a single newline', htmlToPlainText('a<br>b'), 'a\nb');
equal(
	'collapses indentation without collapsing the line structure',
	htmlToPlainText('<p>\n\t\tone   word\n</p>\n<p>  two  </p>'),
	'one word\n\ntwo'
);
equal(
	'caps a run of empty blocks at one blank line',
	htmlToPlainText('<p>one</p><div></div><div></div><p>two</p>'),
	'one\n\ntwo'
);
equal('drops style/script content', htmlToPlainText('<style>p{color:red}</style><p>B</p>'), 'B');
equal(
	'decodes entities, and does not double-decode an escaped one',
	htmlToPlainText('<p>Tom &amp; Jerry, &amp;lt;not a tag&amp;gt;</p>'),
	'Tom & Jerry, &lt;not a tag&gt;'
);
equal('empty markup yields an empty string', htmlToPlainText('<div></div>'), '');
equal(
	'bodyPlainText prefers the text body and keeps its line breaks',
	bodyPlainText('line one\nline two\n\n', '<p>ignored</p>'),
	'line one\nline two'
);
equal(
	'bodyPlainText falls back to de-tagged HTML',
	bodyPlainText(null, '<p>from html</p>'),
	'from html'
);
equal(
	'bodyPlainText treats a whitespace-only text body as absent',
	bodyPlainText(' \n ', null),
	''
);
equal('bodyPlainText with no body at all is empty', bodyPlainText(null, null), '');
equal(
	'bodyPlainText normalizes CRLF in a text body',
	bodyPlainText('a\r\nb', null),
	// A stray \r would render as a control character in the reading view.
	'a\nb'
);

console.log('addressListLabel');
equal(
	'joins addresses with commas',
	addressListLabel(['a@example.com', 'b@example.com']),
	'a@example.com, b@example.com'
);
equal('a null list renders no line', addressListLabel(null), '');
equal('an empty list renders no line', addressListLabel([]), '');
equal('a list of blanks renders no line', addressListLabel(['', '  ']), '');
equal(
	'blank entries are dropped, not joined as gaps',
	addressListLabel(['a@x.com', ' ']),
	'a@x.com'
);

// Production runs in UTC, so these must hold whatever zone this script runs in.
// `\s` because ICU puts a narrow no-break space before AM/PM.
console.log('absoluteTime');
const absolute = (iso: string) => absoluteTime(new Date(iso)).replace(/\s/g, ' ');
equal('winter is EST', absolute('2026-12-22T20:04:00.000Z'), 'Dec 22, 2026, 3:04 PM');
equal('summer is EDT', absolute('2026-07-27T19:04:00.000Z'), 'Jul 27, 2026, 3:04 PM');
equal(
	'late evening stays on its own day',
	absolute('2026-12-23T02:30:00.000Z'),
	'Dec 22, 2026, 9:30 PM'
);

// ---------------------------------------------------------------------------
// Pure: the read/unread filter (US-F03)
// ---------------------------------------------------------------------------

console.log('parseInboxFilter');
equal('accepts all', parseInboxFilter('all'), 'all');
equal('accepts unread', parseInboxFilter('unread'), 'unread');
equal('accepts read', parseInboxFilter('read'), 'read');
equal('defaults a missing param to all', parseInboxFilter(null), 'all');
equal('defaults an unknown value to all rather than erroring', parseInboxFilter('UNREAD'), 'all');
equal('defaults an empty value to all', parseInboxFilter(''), 'all');

console.log('inboxFilterSearch');
equal(
	'sets the param for a non-default filter',
	inboxFilterSearch(new URLSearchParams(), 'unread'),
	'?filter=unread'
);
equal(
	'drops the param for the default filter',
	inboxFilterSearch(new URLSearchParams('filter=unread'), 'all'),
	''
);
equal(
	'preserves other params when switching filter (FR-3)',
	inboxFilterSearch(new URLSearchParams('q=invoice&filter=read'), 'unread'),
	'?q=invoice&filter=unread'
);
equal(
	'preserves other params when clearing the filter',
	inboxFilterSearch(new URLSearchParams('filter=read&q=invoice'), 'all'),
	'?q=invoice'
);

// ---------------------------------------------------------------------------
// Pure: subject/sender search (US-F04)
// ---------------------------------------------------------------------------

console.log('parseInboxQuery');
equal('keeps a plain query', parseInboxQuery('invoice'), 'invoice');
equal('trims surrounding whitespace', parseInboxQuery('  invoice  '), 'invoice');
equal('collapses internal whitespace', parseInboxQuery('invoice   #4'), 'invoice #4');
equal('a missing param is no search', parseInboxQuery(null), '');
equal('a whitespace-only param is no search, not a %% match', parseInboxQuery('   '), '');
check('caps the length', parseInboxQuery('a'.repeat(500)).length === 200);

console.log('inboxSearchSearch');
equal('sets the query param', inboxSearchSearch(new URLSearchParams(), 'invoice'), '?q=invoice');
equal(
	'preserves the filter when searching (FR-3)',
	inboxSearchSearch(new URLSearchParams('filter=unread'), 'invoice'),
	'?filter=unread&q=invoice'
);
equal(
	'clearing drops the param but keeps the filter',
	inboxSearchSearch(new URLSearchParams('filter=unread&q=invoice'), ''),
	'?filter=unread'
);
equal(
	'a whitespace-only query clears rather than searching for nothing',
	inboxSearchSearch(new URLSearchParams('q=invoice'), '   '),
	''
);

console.log('inboxSearchLikePattern');
equal('wraps in wildcards and lowercases', inboxSearchLikePattern('InVoice'), '%invoice%');
equal('escapes a literal percent', inboxSearchLikePattern('50%'), '%50\\%%');
equal('escapes a literal underscore', inboxSearchLikePattern('a_b'), '%a\\_b%');
equal('escapes the escape character itself', inboxSearchLikePattern('a\\b'), '%a\\\\b%');

// ---------------------------------------------------------------------------
// Pure: search operators and paging (US-M05)
// ---------------------------------------------------------------------------

console.log('parseInboxSearch');
const parsed = (q: string) => parseInboxSearch(q);
equal('bare words are text terms', parsed('invoice march').text, ['invoice', 'march']);
equal('a quoted phrase is one term', parsed('"late fee" now').text, ['late fee', 'now']);
equal('an unterminated quote runs to the end', parsed('"late fee').text, ['late fee']);
equal('an empty phrase is ignored', parsed('""').text, []);
equal('from: collects senders', parsed('from:ana from:bo').from, ['ana', 'bo']);
equal('from: takes a quoted value', parsed('from:"Ana Lee" x').from, ['Ana Lee']);
equal('…and the rest stays text', parsed('from:"Ana Lee" x').text, ['x']);
equal('operator keys are case-insensitive', parsed('FROM:ana').from, ['ana']);
equal('to: collects recipients', parsed('to:billing@').to, ['billing@']);
equal('subject: collects subject terms', parsed('subject:invoice').subject, ['invoice']);
equal('subject: with a phrase', parsed('subject:"march invoice"').subject, ['march invoice']);
equal('has:attachment', parsed('has:attachment').hasAttachment, true);
equal('has:attachments (plural) too', parsed('has:Attachments').hasAttachment, true);
equal('is:unread', parsed('is:unread').read, 'unread');
equal('is:read', parsed('is:read').read, 'read');
equal('the last is: read state wins', parsed('is:read is:unread').read, 'unread');
equal('is:starred', parsed('is:starred').starred, true);
equal('in:trash', parsed('in:trash').mailbox, 'trash');
equal('in:anywhere', parsed('in:Anywhere').mailbox, 'anywhere');
equal('before: a valid day', parsed('before:2026-12-01').before, '2026-12-01');
equal('after: accepts slashes and pads', parsed('after:2026/3/7').after, '2026-03-07');
equal('an unknown in: is text', parsed('in:spam').text, ['in:spam']);
equal('…and sets no mailbox', parsed('in:spam').mailbox, null);
equal('an unknown is: is text', parsed('is:bogus').text, ['is:bogus']);
equal('an unknown has: is text', parsed('has:pdf').text, ['has:pdf']);
equal('an impossible date is text', parsed('before:2026-02-30').text, ['before:2026-02-30']);
equal('a non-date is text', parsed('after:yesterday').text, ['after:yesterday']);
equal('an unknown key is text', parsed('foo:bar').text, ['foo:bar']);
equal('a URL is text, not an operator', parsed('https://x.test/a').text, ['https://x.test/a']);
equal('a bare from: with no value is text', parsed('from:').text, ['from:']);
equal('a quoted unknown operator is text without quotes', parsed('is:"bogus x"').text, [
	'is:bogus x'
]);
equal('everything at once', parsed('from:ana "late fee" has:attachment in:archive x'), {
	text: ['late fee', 'x'],
	from: ['ana'],
	to: [],
	subject: [],
	hasAttachment: true,
	read: null,
	starred: false,
	mailbox: 'archive',
	before: null,
	after: null
});
equal('an empty query is an empty search', isEmptySearch(parsed('   ')), true);
equal('an operator alone is not empty', isEmptySearch(parsed('is:starred')), false);

console.log('parseSearchDate');
equal('normalizes a valid day', parseSearchDate('2024-02-29'), '2024-02-29');
equal('rejects Feb 29 in a common year', parseSearchDate('2025-02-29'), null);
equal('rejects month 13', parseSearchDate('2026-13-01'), null);
equal('rejects other shapes', parseSearchDate('12/01/2026'), null);

console.log('searchDateStart');
const dayStart = (day: string) => new Date(searchDateStart(day)).toISOString();
equal('a winter day starts at midnight EST', dayStart('2026-12-23'), '2026-12-23T05:00:00.000Z');
equal('a summer day starts at midnight EDT', dayStart('2026-07-27'), '2026-07-27T04:00:00.000Z');
equal('the day clocks go forward', dayStart('2026-03-08'), '2026-03-08T05:00:00.000Z');
equal('the day after', dayStart('2026-03-09'), '2026-03-09T04:00:00.000Z');
equal('the day clocks go back', dayStart('2026-11-01'), '2026-11-01T04:00:00.000Z');
equal('the day after that', dayStart('2026-11-02'), '2026-11-02T05:00:00.000Z');

console.log('searchHighlightTerms / highlightSegments');
equal(
	'subject terms include subject: values, longest first, lowercased, unique',
	searchHighlightTerms(parsed('Inv subject:invoices inv from:ana'), 'subject'),
	['invoices', 'inv']
);
equal(
	'snippet terms are only text terms',
	searchHighlightTerms(parsed('fee subject:invoice'), 'snippet'),
	['fee']
);
equal('no terms, one plain segment', highlightSegments('Hello', []), [
	{ text: 'Hello', match: false }
]);
equal('marks a case-insensitive match', highlightSegments('Re: Invoice #4', ['invoice']), [
	{ text: 'Re: ', match: false },
	{ text: 'Invoice', match: true },
	{ text: ' #4', match: false }
]);
equal('marks every occurrence', highlightSegments('a b a', ['a']), [
	{ text: 'a', match: true },
	{ text: ' b ', match: false },
	{ text: 'a', match: true }
]);
equal('merges overlapping terms', highlightSegments('invoices', ['invoice', 'voices']), [
	{ text: 'invoices', match: true }
]);
equal(
	'segments always rebuild the text',
	highlightSegments('Late FEE, late fee', ['late fee'])
		.map((seg) => seg.text)
		.join(''),
	'Late FEE, late fee'
);
equal('an empty term marks nothing', highlightSegments('abc', ['']), [
	{ text: 'abc', match: false }
]);

console.log('matchSnippet');
const longBody = `${'intro words '.repeat(30)}the late fee is due ${'tail '.repeat(40)}`;
check(
	'moves the preview to a hit deep in the body',
	matchSnippet(longBody, ['late fee'], 'fallback').startsWith('…') &&
		matchSnippet(longBody, ['late fee'], 'fallback').includes('the late fee is due'),
	matchSnippet(longBody, ['late fee'], 'fallback')
);
equal(
	'keeps the fallback when the hit is near the start',
	matchSnippet('late fee', ['fee'], 'fb'),
	'fb'
);
equal('keeps the fallback when nothing matches', matchSnippet(longBody, ['zzz'], 'fb'), 'fb');

console.log('list cursor / withListParam');
const cursor = { lastMessageAt: 1797948154549, id: '0b6f6d2e-6a3e-4f43-9a7b-6f3c5d2a1b00' };
equal('a cursor round-trips', parseListCursor(encodeListCursor(cursor)), cursor);
equal('a malformed cursor is no cursor', parseListCursor('abc'), null);
equal('a missing cursor is no cursor', parseListCursor(null), null);
equal('an injected cursor is no cursor', parseListCursor("1.x' or 1=1"), null);
equal(
	'load more keeps the list params',
	loadMoreSearch(new URLSearchParams('box=archive&q=x'), cursor),
	`?box=archive&q=x&through=${encodeURIComponent(encodeListCursor(cursor))}`
);
equal(
	'changing the search drops the cursor',
	inboxSearchSearch(new URLSearchParams('q=x&through=1.a'), 'y'),
	'?q=y'
);
equal(
	'changing the filter drops the cursor',
	inboxFilterSearch(new URLSearchParams('through=1.a'), 'unread'),
	'?filter=unread'
);
equal(
	'setting the cursor itself keeps the others',
	withListParam(new URLSearchParams('filter=read'), 'through', '2.b'),
	'?filter=read&through=2.b'
);

// ---------------------------------------------------------------------------
// Pure: prepareEmailHtml + the srcdoc builder (US-G02)
// ---------------------------------------------------------------------------

console.log('prepareEmailHtml');
equal('returns null for a null body', prepareEmailHtml(null), null);
equal('returns null for a blank body', prepareEmailHtml('   '), null);
equal(
	'returns null for a body that is entirely stripped',
	prepareEmailHtml('<script>alert(1)</script>'),
	null
);

const plainHtml = prepareEmailHtml('<p>Hello <strong>there</strong></p>')!;
equal('keeps prose markup', plainHtml.html, '<p>Hello <strong>there</strong></p>');
equal('counts no blocked images when there are none', plainHtml.blockedImageCount, 0);

const remoteImage = prepareEmailHtml('<p>hi</p><img src="https://tracker.example/px.gif">')!;
check(
	'moves a remote image src onto the blocked attribute',
	remoteImage.html.includes(`${BLOCKED_IMAGE_ATTR}="https://tracker.example/px.gif"`),
	remoteImage.html
);
check('leaves no src attribute behind', !/\ssrc=/.test(remoteImage.html), remoteImage.html);
equal('counts the blocked image', remoteImage.blockedImageCount, 1);

equal(
	'counts every blocked image',
	prepareEmailHtml('<img src="http://a/1.png"><img src="//b/2.png">')!.blockedImageCount,
	2
);

const dataImage = prepareEmailHtml('<img src="data:image/gif;base64,R0lGOD">')!;
check('leaves a data: image loading', dataImage.html.includes('src="data:image'), dataImage.html);
equal('does not count a data: image as blocked', dataImage.blockedImageCount, 0);
equal(
	'does not count a cid: image as blocked (nothing to load)',
	prepareEmailHtml('<img src="cid:part1@example">')!.blockedImageCount,
	0
);

const scripted = prepareEmailHtml(
	'<p onclick="x()">hi</p><script>alert(1)</script><iframe src="https://e"></iframe>'
)!;
check('strips scripts', !/script/i.test(scripted.html), scripted.html);
check('strips event handlers', !/onclick/i.test(scripted.html), scripted.html);
check('strips nested iframes', !/iframe/i.test(scripted.html), scripted.html);

const smuggled = prepareEmailHtml(`<img ${BLOCKED_IMAGE_ATTR}="https://evil.example/px.gif">`)!;
equal(
	'a sender-supplied blocked-src attribute does not survive to be restored',
	restoreBlockedImages(smuggled.html).includes('evil.example'),
	false
);

const media = prepareEmailHtml('<video src="https://v/x.mp4" poster="https://v/p.png"></video>')!;
check('drops remote media src outright', !/https:\/\/v\//.test(media.html), media.html);

// A `javascript:` src is removed by DOMPurify's own URI allow-list before this
// pass sees the element, so parking can never restore a scheme the sanitizer
// refused. This is the check that pins that ordering.
const scriptUri = prepareEmailHtml('<p>x</p><img src="javascript:alert(1)">')!;
check(
	'never parks a javascript: src',
	!/javascript:/i.test(scriptUri.html) && scriptUri.blockedImageCount === 0,
	scriptUri.html
);
check(
	'a meta refresh cannot survive to redirect the frame',
	prepareEmailHtml('<meta http-equiv="refresh" content="0;url=https://evil.example">') === null
);

console.log('body choice: hasVisibleText / hasLoadableImage / blockedImageCount');
// The rule these back, and the reason it is shaped this way: the text part is
// dropped ONLY when the HTML has real text of its own. Six review rounds of
// deciding it from a size heuristic over the images produced a bypass at every
// threshold (`width="4"`, then `width="17"`), and each bypass silently discarded a
// readable message. So the heuristic no longer gets to decide that — it only
// decides whether a frame is worth mounting.
const text = (html: string) => prepareEmailHtml(html)?.hasVisibleText ?? null;
const loadable = (html: string) => prepareEmailHtml(html)?.hasLoadableImage ?? null;
const blocked = (html: string) => prepareEmailHtml(html)?.blockedImageCount ?? null;

equal('prose is visible text', text('<p>Hello</p>'), true);
equal('markup with nothing in it is not', text('<div><br></div>'), false);
equal(
	'an image-only body has no visible text',
	text('<img src="https://cdn/h.png" width="600">'),
	false
);
equal(
	'a style-hidden preheader still counts as visible text (style is stripped on write)',
	text('<div style="display:none">preheader junk</div>'),
	true
);
equal(
	'text inside a [hidden] element does not (it renders nothing)',
	text('<div hidden>x</div>'),
	false
);
check(
	'...but the hidden element is still rendered as written (the text test must not mutate the body)',
	prepareEmailHtml('<div hidden>keepme</div><p>hi</p>')!.html.includes('keepme')
);

equal(
	'a hero image with px dimensions could show something',
	loadable('<img src="https://cdn/h.png" width="600" height="400">'),
	true
);
equal(
	'a responsive hero sized in % could too',
	loadable('<img src="https://cdn/h.png" width="100%">'),
	true
);
equal(
	'a 1x1 tracking pixel is not',
	loadable('<img src="https://t/o.gif" width="1" height="1">'),
	false
);
equal(
	'a 600x1 spacer rule is not',
	loadable('<img src="https://cdn/r.png" width="600" height="1">'),
	false
);
equal(
	'a declared 16x16 image is too small to be worth a frame',
	loadable('<img src="https://cdn/logo.png" width="16" height="16">'),
	false
);
equal(
	'a 17x17 one is not',
	loadable('<img src="https://cdn/logo.png" width="17" height="17">'),
	true
);
equal(
	'a dimensionless image stays ambiguous, so the reader decides in the frame',
	loadable('<img src="https://t/o.gif?id=1">'),
	true
);
equal(
	'an image whose src the sanitizer removed is not',
	loadable('<p><img src="javascript:alert(1)" width="600"></p>'),
	false
);
equal(
	'an image inside a [hidden] subtree cannot show anything',
	loadable('<div hidden><img src="https://t/p.gif" width="600" height="400"></div>'),
	false
);
equal(
	'a px unit on a real size is read as a size',
	loadable('<img src="https://cdn/h.png" width="600px">'),
	true
);
equal(
	'a decimal size is read as a size',
	loadable('<img src="https://cdn/h.png" width="600.5">'),
	true
);
equal(
	'a px unit on a pixel size is still a pixel',
	loadable('<img src="https://t/o.gif" width="1px" height="1px">'),
	false
);
equal(
	'a non-numeric size leaves it ambiguous',
	loadable('<img src="https://t/o.gif" width="abc">'),
	true
);
equal(
	'a small number inside the parked URL cannot demote a real image',
	loadable('<img src="https://cdn.example/hero.png?crop=1&h=1&height=2" width="600" height="200">'),
	true
);
equal(
	'alt text mentioning width=1 cannot demote a real image',
	loadable(
		'<img src="https://cdn/hero.png" width="600" height="400" alt="chart width=1 height=1">'
	),
	true
);

equal(
	'a cid: reference this app cannot resolve is not loadable',
	loadable('<img src="cid:img001">'),
	false
);
equal(
	'a data: image is loadable (the bytes are already here)',
	loadable('<img src="data:image/gif;base64,R0lGOD" width="600">'),
	true
);

// Text inside an element the UA stylesheet hides must not suppress the text part:
// `hidden` is not the only such element.
equal('a <dialog> without open renders nothing', text('<dialog>Full invoice text</dialog>'), false);
equal('a <dialog open> does render', text('<dialog open>Shown text</dialog>'), true);
equal('a <datalist> renders nothing', text('<datalist>Real text</datalist>'), false);

// The count is a claim made to the reader, so it must not include images that
// would still be invisible after loading.
equal(
	'a hidden image is blocked but not counted (the notice would be a lie)',
	blocked('<div hidden><img src="https://t/x.gif" width="600" height="400"></div>'),
	0
);
check(
	'...though its src is still parked, because a hidden image is fetched by plenty of browsers',
	prepareEmailHtml('<div hidden><img src="https://t/x.gif"></div>')!.html.includes(
		BLOCKED_IMAGE_ATTR
	)
);

// A `cid:`/`data:` image is never "blocked" (nothing to load, nobody to reach), so
// a body whose only content is one mounts no frame — the honest "no body" line
// renders instead of a blank frame with no notice and no toggle.
equal('a cid: image is not counted as blocked', blocked('<img src="cid:img001">'), 0);
equal(
	'a data: image is not counted as blocked',
	blocked('<img src="data:image/gif;base64,R0lGOD">'),
	0
);
equal('a remote image is', blocked('<img src="https://t/o.gif">'), 1);

// `<template>` keeps its children in a separate fragment `querySelectorAll` cannot
// reach, so the read path drops the element outright...
check(
	'the read path drops <template> so its content cannot hide a remote image',
	prepareEmailHtml('<p>hi</p><template><img src="http://t/px.gif"></template>')!.html ===
		'<p>hi</p>'
);
// ...but the *write* path must not, or the only copy of the message loses the text
// inside it (DOMPurify's default FORBID_CONTENTS includes `template`, and
// AMP-for-Email bodies carry their content exactly that way).
check(
	'the write path keeps text inside a <template> rather than deleting it',
	(sanitizeEmailHtml('<div><template>Order shipped!</template></div>') ?? '').includes(
		'Order shipped!'
	),
	sanitizeEmailHtml('<div><template>Order shipped!</template></div>')
);

console.log('buildEmailSrcdoc');
const blockedDoc = buildEmailSrcdoc(remoteImage.html);
check('is a full document', blockedDoc.startsWith('<!doctype html>'), blockedDoc.slice(0, 40));
check(
	'restricts img-src to data: while images are blocked',
	blockedDoc.includes("default-src 'none'; img-src data:;"),
	blockedDoc
);
check(
	'keeps the image blocked in the document body',
	blockedDoc.includes(BLOCKED_IMAGE_ATTR) && !/\ssrc=/.test(blockedDoc),
	blockedDoc
);

check(
	'forces every link into a new browsing context, which the sandbox then blocks',
	blockedDoc.includes('<base target="_blank">'),
	blockedDoc
);

const loadedDoc = buildEmailSrcdoc(remoteImage.html, { showImages: true });
// The stylesheet mentions the attribute too (that's the placeholder selector),
// so the "nothing is still blocked" half has to look at the body, not the
// whole document.
const loadedBody = loadedDoc.slice(loadedDoc.indexOf('<body>'));
check(
	'restores the src once images are loaded',
	loadedBody.includes('src="https://tracker.example/px.gif"') &&
		!loadedBody.includes(BLOCKED_IMAGE_ATTR),
	loadedBody
);
check(
	'opens img-src for remote schemes once images are loaded',
	loadedDoc.includes('img-src data: https: http:;'),
	loadedDoc
);
equal(
	'restoreBlockedImages is a no-op on markup with nothing blocked',
	restoreBlockedImages('<p>plain</p>'),
	'<p>plain</p>'
);

// ---------------------------------------------------------------------------
// Pure: formatFileSize (US-G03)
// ---------------------------------------------------------------------------

console.log('formatFileSize');
equal('renders whole bytes with no decimal', formatFileSize(512), '512 B');
equal('switches to KB at 1000 bytes (decimal units)', formatFileSize(1000), '1 KB');
equal('keeps one decimal place', formatFileSize(24_100), '24.1 KB');
equal('trims a trailing .0', formatFileSize(2_000_000), '2 MB');
equal('scales to MB', formatFileSize(1_500_000), '1.5 MB');
equal('scales to GB', formatFileSize(3_200_000_000), '3.2 GB');
// Absurd on purpose: the point is that the unit index stops at `TB` and renders a
// large number, rather than walking off the array and rendering `undefined`.
equal(
	'clamps at the largest unit rather than running off the array',
	formatFileSize(1e18),
	'1000000 TB'
);
equal('renders a zero-byte attachment honestly', formatFileSize(0), '0 B');
// Guards, not expected inputs: `size_bytes` is written from the bytes actually
// downloaded. A `NaN` reaching a message header would render "NaN undefined".
equal('never renders NaN', formatFileSize(Number.NaN), '0 B');
equal('never renders a negative size', formatFileSize(-5), '0 B');
equal('never renders Infinity', formatFileSize(Number.POSITIVE_INFINITY), '0 B');

// ---------------------------------------------------------------------------
// Pure: download headers (US-G03)
// ---------------------------------------------------------------------------

console.log('attachmentContentDisposition');
equal(
	'forces a download and emits both filename forms',
	attachmentContentDisposition('invoice.pdf'),
	`attachment; filename="invoice.pdf"; filename*=UTF-8''invoice.pdf`
);
check(
	'is never inline, whatever the name',
	attachmentContentDisposition('page.html').startsWith('attachment;')
);
const unicodeName = attachmentContentDisposition('rapport-café.pdf');
check(
	'percent-encodes a non-ASCII name in filename*',
	unicodeName.includes("filename*=UTF-8''rapport-caf%C3%A9.pdf"),
	unicodeName
);
check(
	'falls back to an ASCII-only quoted filename for clients that ignore filename*',
	unicodeName.includes('filename="rapport-caf_.pdf"'),
	unicodeName
);
const extValue = attachmentContentDisposition("report'(final)*.pdf");
check(
	'percent-encodes the ext-value chars encodeURIComponent misses',
	extValue.includes("filename*=UTF-8''report%27%28final%29%2A.pdf"),
	extValue
);
const injected = attachmentContentDisposition('a"; x=y\r\nX-Evil: 1.txt');
check('escapes a quote that would end the parameter', !/[^*]="a"/.test(injected), injected);
check('strips CR/LF from the quoted form', !/[\r\n]/.test(injected), injected);
equal(
	'never yields an empty filename',
	attachmentContentDisposition(''),
	`attachment; filename="attachment"; filename*=UTF-8''attachment`
);

console.log('downloadContentType');
equal('passes a plain type through', downloadContentType('application/pdf'), 'application/pdf');
equal('lowercases and trims', downloadContentType('  IMAGE/PNG '), 'image/png');
equal(
	'rejects a type carrying parameters',
	downloadContentType('text/html; charset=utf-8'),
	'application/octet-stream'
);
equal(
	'rejects a header-injecting type',
	downloadContentType('text/plain\r\nX-Evil: 1'),
	'application/octet-stream'
);
equal('rejects an empty type', downloadContentType(''), 'application/octet-stream');

// ---------------------------------------------------------------------------
// Pure: mailboxes and thread ops (US-M01)
// ---------------------------------------------------------------------------

console.log('mailbox / thread-ops');
equal('parses a known mailbox', parseMailbox('trash'), 'trash');
equal('falls back to the Inbox for junk', parseMailbox('spam'), 'inbox');
equal('the Inbox link drops ?box=', mailboxSearch('inbox'), '');
equal('another mailbox sets only ?box=', mailboxSearch('starred'), '?box=starred');
equal('nav order', [...MAILBOXES], ['inbox', 'starred', 'sent', 'archive', 'trash']);
equal('archive undoes to unarchive', inverseThreadOp('archive'), 'unarchive');
equal('trash undoes to restore', inverseThreadOp('trash'), 'restore');
equal('delete forever has no undo', inverseThreadOp('deleteForever'), null);
equal('one-thread message', threadOpMessage('archive', 1), 'Archived.');
equal('many-thread message', threadOpMessage('trash', 3), '3 threads moved to Trash.');
equal(
	'action URL carries the list params',
	threadActionSearch('star', new URLSearchParams('box=starred&q=x')),
	'?/star&box=starred&q=x'
);
equal(
	'action URL drops a stale action key',
	threadActionSearch('trash', new URLSearchParams('/star=&box=archive')),
	'?/trash&box=archive'
);

// US-M06: multi-select helpers.
const picked = [
	{ id: 'a', isRead: true, isStarred: true },
	{ id: 'b', isRead: false, isStarred: false },
	{ id: 'c', isRead: true, isStarred: false }
];
equal('star sends only the unstarred', threadsChangedBy('star', picked), ['b', 'c']);
equal('unstar sends only the starred', threadsChangedBy('unstar', picked), ['a']);
equal('mark read sends only the unread', threadsChangedBy('markRead', picked), ['b']);
equal('mark unread sends only the read', threadsChangedBy('markUnread', picked), ['a', 'c']);
equal('archive sends every id', threadsChangedBy('archive', picked), ['a', 'b', 'c']);
equal('inbox moves', moveThreadOps('inbox'), { archive: 'archive', trash: 'trash' });
equal('archive moves', moveThreadOps('archive'), { archive: 'unarchive', trash: 'trash' });
// An `in:` search mixes mailboxes under ?box=inbox: the threads' own state wins.
const trashedRow = { isArchived: false, isTrashed: true };
const archivedRow = { isArchived: true, isTrashed: false };
const inboxRow = { isArchived: false, isTrashed: false };
equal('a trashed row in an inbox search restores', moveThreadOps('inbox', [trashedRow]), {
	archive: null,
	trash: 'restore'
});
equal('an archived row in an inbox search moves to Inbox', moveThreadOps('inbox', [archivedRow]), {
	archive: 'unarchive',
	trash: 'trash'
});
equal('a mixed selection gets the ordinary pair', moveThreadOps('trash', [trashedRow, inboxRow]), {
	archive: 'archive',
	trash: 'trash'
});
equal(
	'narrowing: trashing a mixed selection sends only the untrashed',
	threadsChangedBy('trash', [
		{ id: 'a', isRead: true, isStarred: false, ...trashedRow },
		{ id: 'b', isRead: true, isStarred: false, ...inboxRow }
	]),
	['b']
);
equal('trash moves', moveThreadOps('trash'), { archive: null, trash: 'restore' });
equal('recipient, one', recipientLabel(['a@example.com']), 'a@example.com');
equal(
	'recipient, more',
	recipientLabel([' a@example.com', '', 'b@example.com', 'c@example.com']),
	'a@example.com +2'
);
equal('recipient, none', recipientLabel([]), '');

// ---------------------------------------------------------------------------
// listInboxThreads against the live DB
// ---------------------------------------------------------------------------

function requireEnv(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`Missing ${name}`);
	return value;
}

const client = createClient({
	url: requireEnv('TURSO_DATABASE_URL'),
	authToken: requireEnv('TURSO_AUTH_TOKEN')
});
const db = drizzle(client, { schema }) as unknown as Database;

const stamp = `inbox-list-verify-${process.pid}`;
const threadIds: string[] = [];
const emailIds: string[] = [];
// Deleted first in the `finally`: the remote Turso connection enforces the FKs,
// so an attachment row outlives no email row.
const attachmentIds: string[] = [];

/** A distinct base time well in the past so seeded rows can't outrank real mail. */
// 9 PM Eastern on Jan 1, already Jan 2 in UTC: the date searches below must go by the former.
const base = new Date('2020-01-02T02:00:00.000Z').getTime();
const at = (offsetMinutes: number) => new Date(base + offsetMinutes * 60_000);

try {
	console.log('listInboxThreads — live DB');

	// Three threads: oldest activity, newest activity, and one whose only email
	// is soft-deleted. Plus a two-message thread to pin the "latest email wins"
	// preview and the message count.
	const [older, newer, deletedOnly, multi] = await db
		.insert(threads)
		.values([
			{ subject: `${stamp} older`, lastMessageAt: at(0), isRead: true },
			{ subject: `${stamp} newer`, lastMessageAt: at(20), isRead: false },
			{ subject: `${stamp} deleted-only`, lastMessageAt: at(10), isRead: true },
			{ subject: `${stamp} multi`, lastMessageAt: at(15), isRead: false }
		])
		.returning();
	threadIds.push(older.id, newer.id, deletedOnly.id, multi.id);

	const seededEmails = await db
		.insert(emails)
		.values([
			{
				threadId: older.id,
				messageId: `<${stamp}-older@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'older@example.com',
				fromName: 'Older Sender',
				toEmails: ['owner@example.com'],
				subject: 'Older subject',
				bodyText: 'Older body',
				isRead: true,
				receivedAt: at(0)
			},
			{
				threadId: newer.id,
				messageId: `<${stamp}-newer@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'newer@example.com',
				fromName: null,
				toEmails: ['owner@example.com'],
				subject: 'Newer subject',
				bodyText: null,
				bodyHtml: '<p>Newer <strong>body</strong></p>',
				receivedAt: at(20)
			},
			{
				threadId: deletedOnly.id,
				messageId: `<${stamp}-deleted@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'deleted@example.com',
				toEmails: ['owner@example.com'],
				subject: 'Deleted subject',
				bodyText: 'Deleted body',
				isDeleted: true,
				receivedAt: at(10)
			},
			// The older of the two, and soft-deleted, so it must not be the preview.
			{
				threadId: multi.id,
				messageId: `<${stamp}-multi-1@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'first@example.com',
				toEmails: ['owner@example.com'],
				subject: 'First in thread',
				bodyText: 'First body',
				receivedAt: at(11)
			},
			{
				threadId: multi.id,
				messageId: `<${stamp}-multi-2@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'second@example.com',
				fromName: 'Second Sender',
				toEmails: ['owner@example.com', 'other@example.com'],
				ccEmails: ['cc-one@example.com', 'cc-two@example.com'],
				subject: 'Second in thread',
				bodyText: 'Second body',
				receivedAt: at(15)
			},
			{
				threadId: multi.id,
				messageId: `<${stamp}-multi-3@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'third@example.com',
				toEmails: ['owner@example.com'],
				subject: 'Third but deleted',
				bodyText: 'Third body',
				isDeleted: true,
				receivedAt: at(18)
			}
		])
		.returning();
	emailIds.push(...seededEmails.map((row) => row.id));

	const rows = await listInboxThreads(db, { limit: 200 });
	const seeded = rows.filter((row) => threadIds.includes(row.threadId));

	check('returns a row for each thread with a visible email', seeded.length === 3, seeded.length);
	check(
		'excludes a thread whose only email is soft-deleted',
		!seeded.some((row) => row.threadId === deletedOnly.id)
	);
	equal(
		'orders by last_message_at descending',
		seeded.map((row) => row.threadSubject),
		[`${stamp} newer`, `${stamp} multi`, `${stamp} older`]
	);

	const multiRow = seeded.find((row) => row.threadId === multi.id)!;
	equal(
		'previews the latest non-deleted email, not the newest deleted one',
		multiRow.subject,
		'Second in thread'
	);
	equal('carries that email’s sender', multiRow.fromEmail, 'second@example.com');
	equal('counts only non-deleted emails in the thread', multiRow.messageCount, 2);

	const newerRow = seeded.find((row) => row.threadId === newer.id)!;
	equal('counts a single-email thread as one', newerRow.messageCount, 1);
	equal('carries the thread read state', newerRow.isRead, false);
	equal('carries the read state of a read thread', seeded.at(-1)!.isRead, true);
	check('exposes lastMessageAt as a Date', newerRow.lastMessageAt instanceof Date);
	equal(
		'an HTML-only body still yields a snippet',
		bodySnippet(newerRow.bodyText, newerRow.bodyHtml),
		'Newer body'
	);
	equal(
		'a nameless sender falls back to the address for display',
		senderLabel(newerRow.fromName, newerRow.fromEmail),
		'newer@example.com'
	);

	// US-M06: a row says which way its preview email went, and to whom.
	equal('carries the preview direction', newerRow.direction, 'inbound');
	check('carries the preview recipients', Array.isArray(newerRow.toEmails), newerRow.toEmails);

	const limited = await listInboxThreads(db, { limit: 1 });
	check('honors the limit', limited.length === 1, limited.length);

	// -------------------------------------------------------------------------
	// The read/unread filter (US-F03)
	// -------------------------------------------------------------------------

	console.log('listInboxThreads — filter (US-F03)');

	const mine = (rows: Awaited<ReturnType<typeof listInboxThreads>>) =>
		rows.filter((row) => threadIds.includes(row.threadId)).map((row) => row.threadSubject);

	equal(
		'filter=unread hides threads where is_read is true',
		mine(await listInboxThreads(db, { limit: 200, filter: 'unread' })),
		[`${stamp} newer`, `${stamp} multi`]
	);
	equal(
		'filter=read hides unread threads, and still excludes the soft-deleted-only one',
		mine(await listInboxThreads(db, { limit: 200, filter: 'read' })),
		[`${stamp} older`]
	);
	equal(
		'filter=all matches the unfiltered default',
		mine(await listInboxThreads(db, { limit: 200, filter: 'all' })),
		mine(rows)
	);

	// -------------------------------------------------------------------------
	// Subject/sender search (US-F04)
	// -------------------------------------------------------------------------

	console.log('listInboxThreads — search (US-F04)');

	const found = async (query: string, filter?: 'all' | 'unread' | 'read') =>
		mine(await listInboxThreads(db, { limit: 200, filter, query }));

	equal('matches a subject substring', await found('older'), [`${stamp} older`]);
	equal('is case-insensitive', await found('OLDER'), [`${stamp} older`]);
	equal('matches every seeded thread on the shared stamp, in list order', await found(stamp), [
		`${stamp} newer`,
		`${stamp} multi`,
		`${stamp} older`
	]);
	equal(
		'matches the sender address of a member email that is not the preview',
		await found('first@example.com'),
		[`${stamp} multi`]
	);
	equal('matches a sender display name', await found('second sender'), [`${stamp} multi`]);
	equal('ignores the sender of a soft-deleted email', await found('third@example.com'), []);
	equal('a query with no hits returns nothing', await found(`${stamp} nothing-matches`), []);
	equal('a bare wildcard is matched literally, not as "everything"', await found('%'), []);
	equal('search and filter narrow together (FR-3)', await found(stamp, 'unread'), [
		`${stamp} newer`,
		`${stamp} multi`
	]);
	equal('a whitespace-only query is not a search', await found('   '), [
		`${stamp} newer`,
		`${stamp} multi`,
		`${stamp} older`
	]);

	// -------------------------------------------------------------------------
	// Search operators, body search, count and keyset paging (US-M05)
	// -------------------------------------------------------------------------

	console.log('listInboxThreads — operators (US-M05)');

	equal('a bare word matches the body text', await found('second body'), [`${stamp} multi`]);
	equal('a quoted phrase must appear together', await found('"newer body"'), []);
	equal('…as markup, where the words are split by a tag', await found('<strong>body'), [
		`${stamp} newer`
	]);
	equal('…but not the body of a soft-deleted email', await found('third body'), []);
	equal('a bare word matches a Cc address', await found('cc-two@example.com'), [`${stamp} multi`]);
	equal('from: matches only the sender', await found(`from:second ${stamp}`), [`${stamp} multi`]);
	equal('from: does not match a recipient', await found(`from:cc-two ${stamp}`), []);
	equal('to: matches a To address', await found(`to:other@example.com ${stamp}`), [
		`${stamp} multi`
	]);
	equal('to: matches a Cc address', await found(`to:cc-one ${stamp}`), [`${stamp} multi`]);
	equal('subject: matches a message subject', await found(`subject:"second in thread"`), [
		`${stamp} multi`
	]);
	equal('subject: does not search the body', await found(`subject:"second body"`), []);
	equal(
		'two phrases may match two messages of one thread',
		await found('"first body" "second body"'),
		[`${stamp} multi`]
	);
	equal('…but every term must match somewhere', await found('"first body" "nowhere at all"'), []);
	equal('is:unread narrows like the filter', await found(`${stamp} is:unread`), [
		`${stamp} newer`,
		`${stamp} multi`
	]);
	equal('is:read', await found(`${stamp} is:read`), [`${stamp} older`]);
	equal(
		'is:read contradicting the Unread tab finds nothing',
		await found(`${stamp} is:read`, 'unread'),
		[]
	);
	equal('after: on a day keeps that day', await found(`${stamp} after:2020-01-01`), [
		`${stamp} newer`,
		`${stamp} multi`,
		`${stamp} older`
	]);
	equal('after: the next day drops them all', await found(`${stamp} after:2020-01-02`), []);
	equal('before: the seeded day drops them all', await found(`${stamp} before:2020-01-01`), []);
	equal('before: the next day keeps them', (await found(`${stamp} before:2020-01-02`)).length, 3);
	equal('an operator typo is text, so it finds nothing', await found(`${stamp} is:unred`), []);
	equal('the count agrees with the list', await countInboxThreads(db, { query: stamp }), 3);
	equal(
		'the count excludes a thread with no visible email',
		await countInboxThreads(db, { query: `${stamp} deleted-only` }),
		0
	);

	console.log('listInboxThreads — keyset paging (US-M05)');
	const all3 = await listInboxThreads(db, { query: stamp, limit: 10 });
	const page1 = await listInboxThreads(db, { query: stamp, limit: 2 });
	const lastOf = (row: (typeof page1)[number]) => ({
		lastMessageAt: row.lastMessageAt.getTime(),
		id: row.threadId
	});
	const page2 = await listInboxThreads(db, {
		query: stamp,
		limit: 2,
		olderThan: lastOf(page1[1])
	});
	equal(
		'two pages join up with no gap or repeat',
		[...page1, ...page2].map((row) => row.threadId),
		all3.map((row) => row.threadId)
	);
	equal(
		'through: returns every row down to and including the cursor',
		(await listInboxThreads(db, { query: stamp, through: lastOf(page1[1]), limit: 10 })).map(
			(row) => row.threadId
		),
		page1.map((row) => row.threadId)
	);

	// Three threads with the identical last_message_at: the id tie-breaker must
	// page through them one at a time without skipping or repeating any.
	const tied = await db
		.insert(threads)
		.values([0, 1, 2].map((n) => ({ subject: `${stamp} tied ${n}`, lastMessageAt: at(40) })))
		.returning();
	threadIds.push(...tied.map((row) => row.id));
	const tiedEmails = await db
		.insert(emails)
		.values(
			tied.map((row, n) => ({
				threadId: row.id,
				messageId: `<${stamp}-tied-${n}@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'tied@example.com',
				toEmails: ['owner@example.com'],
				subject: `Tied ${n}`,
				bodyText: 'tied body',
				receivedAt: at(40)
			}))
		)
		.returning();
	emailIds.push(...tiedEmails.map((row) => row.id));
	const tiedAll = await listInboxThreads(db, { query: `${stamp} tied`, limit: 10 });
	const walked: string[] = [];
	let cursorRow: (typeof tiedAll)[number] | undefined;
	for (let step = 0; step < 5; step++) {
		const next = await listInboxThreads(db, {
			query: `${stamp} tied`,
			limit: 1,
			olderThan: cursorRow ? lastOf(cursorRow) : undefined
		});
		if (next.length === 0) break;
		walked.push(next[0].threadId);
		cursorRow = next[0];
	}
	equal(
		'paging one at a time walks tied timestamps in id order',
		walked,
		tiedAll.map((r) => r.threadId)
	);
	equal('…and visits each tied thread once', new Set(walked).size, 3);

	const [hasFile] = await db
		.insert(attachments)
		.values({
			emailId: seededEmails[0].id,
			filename: 'march.pdf',
			contentType: 'application/pdf',
			sizeBytes: 10,
			r2ObjectKey: `${stamp}/search-attachment`
		})
		.returning();
	attachmentIds.push(hasFile.id);
	equal('has:attachment finds the thread with a file', await found(`${stamp} has:attachment`), [
		`${stamp} older`
	]);

	// -------------------------------------------------------------------------
	// listThreadEmails (US-G01)
	// -------------------------------------------------------------------------

	console.log('listThreadEmails — live DB');

	const threadEmails = await listThreadEmails(db, multi.id);
	equal(
		'returns every visible message oldest first, excluding the soft-deleted one',
		threadEmails.map((row) => row.subject),
		['First in thread', 'Second in thread']
	);
	check(
		'is the ascending mirror of the list’s newest-first preview pick',
		threadEmails[0].receivedAt.getTime() < threadEmails[1].receivedAt.getTime()
	);
	equal(
		'carries the recipients the thread view renders',
		addressListLabel(threadEmails[1].toEmails),
		'owner@example.com, other@example.com'
	);
	equal(
		'carries the cc list',
		addressListLabel(threadEmails[1].ccEmails),
		'cc-one@example.com, cc-two@example.com'
	);
	equal(
		'renders no cc line for an email without one',
		addressListLabel(threadEmails[0].ccEmails),
		''
	);
	equal(
		'a single-email thread returns just that email',
		(await listThreadEmails(db, newer.id)).map((row) => row.subject),
		['Newer subject']
	);
	equal(
		'a thread whose only email is soft-deleted has no visible message (the load 404s on this)',
		await listThreadEmails(db, deletedOnly.id),
		[]
	);
	equal(
		'an unknown thread id yields no messages',
		await listThreadEmails(db, `${stamp}-missing`),
		[]
	);

	// -------------------------------------------------------------------------
	// markThreadRead (US-F02)
	// -------------------------------------------------------------------------

	console.log('markThreadRead — live DB');

	await markThreadRead(db, multi.id);

	const multiEmails = await db.select().from(emails).where(eq(emails.threadId, multi.id));
	check(
		'marks every email in the thread read, soft-deleted ones included',
		multiEmails.length === 3 && multiEmails.every((row) => row.isRead),
		multiEmails.map((row) => [row.subject, row.isRead])
	);
	equal('recomputes the thread flag to read', (await getThreadById(db, multi.id))!.isRead, true);

	// An unread email that is soft-deleted must not pin the thread unread: it is
	// not a visible message, so there'd be nothing on screen to explain the dot.
	const [hiddenUnread] = await db
		.insert(emails)
		.values([
			{
				threadId: multi.id,
				messageId: `<${stamp}-multi-4@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'fourth@example.com',
				toEmails: ['owner@example.com'],
				subject: 'Deleted and unread',
				isDeleted: true,
				isRead: false,
				receivedAt: at(19)
			}
		])
		.returning();
	emailIds.push(hiddenUnread.id);
	await markThreadRead(db, multi.id);
	equal(
		'a soft-deleted unread email does not keep the thread unread',
		(await getThreadById(db, multi.id))!.isRead,
		true
	);

	// The recompute is what protects against a message arriving mid-open.
	const [arrived] = await db
		.insert(emails)
		.values([
			{
				threadId: older.id,
				messageId: `<${stamp}-older-2@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'later@example.com',
				toEmails: ['owner@example.com'],
				subject: 'Arrived later',
				isRead: false,
				receivedAt: at(30)
			}
		])
		.returning();
	emailIds.push(arrived.id);
	await db.update(threads).set({ isRead: false }).where(eq(threads.id, older.id));
	await markThreadRead(db, older.id);
	equal(
		'marking read clears a thread whose newly arrived message is now read too',
		(await getThreadById(db, older.id))!.isRead,
		true
	);

	// Unknown thread id: a no-op, not a throw (a deleted thread must not 500).
	await markThreadRead(db, `${stamp}-missing`);
	check('is a no-op for an unknown thread id', true);
	equal(
		'getThreadById misses on an unknown id',
		await getThreadById(db, `${stamp}-missing`),
		undefined
	);

	// -------------------------------------------------------------------------
	// listAttachmentsForEmails / getThreadAttachment against the live DB (US-G03)
	// -------------------------------------------------------------------------

	console.log('attachment queries — live DB');
	const visibleMulti = (await listThreadEmails(db, multi.id))[0];
	// `hiddenUnread` above is the multi thread's soft-deleted-and-unread email —
	// exactly the row an attachment must become unreachable through.
	const [firstFile, secondFile, deletedFile] = await db
		.insert(attachments)
		.values([
			{
				emailId: visibleMulti.id,
				filename: 'invoice.pdf',
				contentType: 'application/pdf',
				sizeBytes: 24_100,
				r2ObjectKey: `inbound/${stamp}/one-invoice.pdf`,
				createdAt: at(0)
			},
			{
				emailId: visibleMulti.id,
				filename: 'photo.jpg',
				contentType: 'image/jpeg',
				sizeBytes: 1_500_000,
				r2ObjectKey: `inbound/${stamp}/two-photo.jpg`,
				createdAt: at(1)
			},
			{
				emailId: hiddenUnread.id,
				filename: 'hidden.txt',
				contentType: 'text/plain',
				sizeBytes: 12,
				r2ObjectKey: `inbound/${stamp}/three-hidden.txt`,
				createdAt: at(2)
			}
		])
		.returning();
	attachmentIds.push(firstFile.id, secondFile.id, deletedFile.id);

	const forVisible = await listAttachmentsForEmails(db, [visibleMulti.id]);
	equal(
		'returns a message’s attachments in insertion order',
		forVisible.map((row) => row.filename),
		['invoice.pdf', 'photo.jpg']
	);
	// The read path never sees the storage key, but the query does — the download
	// endpoint is the only thing allowed to resolve it.
	equal(
		'carries the R2 object key, not a URL',
		forVisible[0].r2ObjectKey.startsWith('inbound/'),
		true
	);
	const forBoth = await listAttachmentsForEmails(db, [visibleMulti.id, hiddenUnread.id]);
	equal(
		'one query covers every email id it is handed',
		forBoth.filter((row) => attachmentIds.includes(row.id)).length,
		3
	);
	equal('returns nothing for an empty id list', await listAttachmentsForEmails(db, []), []);
	equal(
		'returns nothing for an email with no attachments',
		await listAttachmentsForEmails(db, [older.id]),
		[]
	);

	const scoped = await getThreadAttachment(db, multi.id, firstFile.id);
	equal('finds an attachment scoped to its own thread', scoped?.filename, 'invoice.pdf');
	equal('exposes the object key the endpoint presigns', scoped?.r2ObjectKey, firstFile.r2ObjectKey);
	// The whole point of scoping the lookup: holding an attachment id is not
	// authorization to fetch it through *any* thread's URL.
	equal(
		'misses when the attachment belongs to another thread',
		await getThreadAttachment(db, older.id, firstFile.id),
		undefined
	);
	equal(
		'misses when the attachment’s email is soft-deleted',
		await getThreadAttachment(db, multi.id, deletedFile.id),
		undefined
	);
	equal(
		'misses on an unknown attachment id',
		await getThreadAttachment(db, multi.id, `${stamp}-missing`),
		undefined
	);

	// -------------------------------------------------------------------------
	// softDeleteThreadEmail (US-G04)
	// -------------------------------------------------------------------------

	console.log('softDeleteThreadEmail — live DB');

	// The `older` thread holds two visible emails at this point: its original one
	// and `arrived`, both marked read by the section above.
	equal(
		'the thread under test starts with two visible messages',
		(await listThreadEmails(db, older.id)).length,
		2
	);

	equal(
		'reports not-found for an unknown email id',
		await softDeleteThreadEmail(db, older.id, `${stamp}-missing`),
		{ found: false, visibleRemaining: 0 }
	);
	// Holding an email id is not permission to delete it through another thread's
	// URL — the thread id is part of the update's `where`, so this must miss *and*
	// leave the email alone.
	equal(
		'reports not-found when the email belongs to another thread',
		await softDeleteThreadEmail(db, older.id, visibleMulti.id),
		{ found: false, visibleRemaining: 0 }
	);
	equal(
		'a cross-thread attempt does not delete the email',
		(await db.select().from(emails).where(eq(emails.id, visibleMulti.id)))[0].isDeleted,
		false
	);

	// An unread message deleted must not leave the thread pinned unread: there
	// would be no visible message on screen to explain the inbox's unread dot.
	const [unreadPest] = await db
		.insert(emails)
		.values([
			{
				threadId: older.id,
				messageId: `<${stamp}-older-3@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'pest@example.com',
				toEmails: ['owner@example.com'],
				subject: 'Unread and unwanted',
				isRead: false,
				receivedAt: at(31)
			}
		])
		.returning();
	emailIds.push(unreadPest.id);
	await db.update(threads).set({ isRead: false }).where(eq(threads.id, older.id));
	const pestDeleted = await softDeleteThreadEmail(db, older.id, unreadPest.id);
	equal('deleting the unread message leaves the other two visible', pestDeleted, {
		found: true,
		visibleRemaining: 2
	});
	equal(
		'recomputes the thread flag to read once the unread message is gone',
		(await getThreadById(db, older.id))!.isRead,
		true
	);

	const [pestRow] = await db.select().from(emails).where(eq(emails.id, unreadPest.id));
	check(
		'soft delete sets is_deleted without destroying the row',
		pestRow !== undefined && pestRow.isDeleted && pestRow.subject === 'Unread and unwanted',
		pestRow
	);
	check(
		'the deleted message is gone from listThreadEmails',
		!(await listThreadEmails(db, older.id)).some((row) => row.id === unreadPest.id)
	);
	// A double-submitted form must not answer 404 for a message that really was
	// deleted.
	equal(
		'deleting an already-deleted message is idempotent',
		await softDeleteThreadEmail(db, older.id, unreadPest.id),
		{
			found: true,
			visibleRemaining: 2
		}
	);

	// Down to the last visible message: `visibleRemaining` is what tells the action
	// to send the owner back to `/inbox` instead of a thread that now 404s.
	const [first, second] = await listThreadEmails(db, older.id);
	equal(
		'deleting one of two leaves one visible',
		await softDeleteThreadEmail(db, older.id, first.id),
		{
			found: true,
			visibleRemaining: 1
		}
	);
	equal(
		'deleting the last visible message reports none remaining',
		await softDeleteThreadEmail(db, older.id, second.id),
		{
			found: true,
			visibleRemaining: 0
		}
	);
	equal(
		'the emptied thread has no visible messages left',
		await listThreadEmails(db, older.id),
		[]
	);
	// Same rule as the inner join: a thread with no visible email is not a thread
	// the inbox lists.
	check(
		'the emptied thread drops out of listInboxThreads',
		!(await listInboxThreads(db)).some((row) => row.threadId === older.id)
	);
	check(
		'the thread row itself is not destroyed',
		(await getThreadById(db, older.id)) !== undefined
	);

	// -------------------------------------------------------------------------
	// Mailboxes and thread state (US-M01)
	// -------------------------------------------------------------------------
	console.log('mailboxes — live DB');

	const [mbIn, mbSent, mbGone] = await db
		.insert(threads)
		.values([
			{ subject: `${stamp} mb-in`, lastMessageAt: at(30), isRead: false },
			{ subject: `${stamp} mb-sent`, lastMessageAt: at(31), isRead: true },
			{ subject: `${stamp} mb-gone`, lastMessageAt: at(32), isRead: true }
		])
		.returning();
	threadIds.push(mbIn.id, mbSent.id, mbGone.id);
	const mbEmails = await db
		.insert(emails)
		.values([
			{
				threadId: mbIn.id,
				messageId: `<${stamp}-mb-in-1@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'mailbox@example.com',
				toEmails: ['owner@example.com'],
				subject: 'Mailbox inbound',
				bodyText: 'one',
				isRead: true,
				receivedAt: at(29)
			},
			{
				threadId: mbIn.id,
				messageId: `<${stamp}-mb-in-2@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'mailbox@example.com',
				toEmails: ['owner@example.com'],
				subject: 'Mailbox inbound 2',
				bodyText: 'two',
				isRead: false,
				receivedAt: at(30)
			},
			{
				threadId: mbSent.id,
				messageId: `<${stamp}-mb-sent@invalid>`,
				direction: 'outbound' as const,
				fromEmail: 'owner@example.com',
				toEmails: ['someone@example.com'],
				subject: 'Mailbox outbound',
				bodyText: 'sent',
				isRead: true,
				receivedAt: at(31)
			},
			{
				threadId: mbGone.id,
				messageId: `<${stamp}-mb-gone@invalid>`,
				direction: 'inbound' as const,
				fromEmail: 'purge@example.com',
				toEmails: ['owner@example.com'],
				subject: 'To be purged',
				bodyText: 'bye',
				isRead: true,
				receivedAt: at(32)
			}
		])
		.returning();
	emailIds.push(...mbEmails.map((row) => row.id));
	const goneEmail = mbEmails[3];
	const [goneAttachment] = await db
		.insert(attachments)
		.values({
			emailId: goneEmail.id,
			filename: 'a.txt',
			contentType: 'text/plain',
			sizeBytes: 1,
			r2ObjectKey: `${stamp}/purge-key`
		})
		.returning();
	attachmentIds.push(goneAttachment.id);

	const ids = (rows: { threadId: string }[]) =>
		rows.map((row) => row.threadId).filter((id) => [mbIn.id, mbSent.id, mbGone.id].includes(id));
	const inBox = async (mailbox: (typeof MAILBOXES)[number], extra = {}) =>
		ids(await listInboxThreads(db, { limit: 500, mailbox, ...extra }));

	equal('new threads are in the Inbox', (await inBox('inbox')).length, 3);
	equal('only the outbound thread is in Sent', await inBox('sent'), [mbSent.id]);
	equal('nothing starred yet', await inBox('starred'), []);
	const unreadBefore = (await mailboxCounts(db)).inboxUnread;

	equal(
		'star reports the rows it touched',
		await setThreadsStarred(db, [mbIn.id, 'nope'], true),
		1
	);
	equal('a starred thread is in Starred', await inBox('starred'), [mbIn.id]);
	check(
		'the list row carries isStarred',
		(await listInboxThreads(db, { limit: 500 })).find((r) => r.threadId === mbIn.id)?.isStarred ===
			true
	);

	await archiveThreads(db, [mbIn.id]);
	check('archive leaves the Inbox', !(await inBox('inbox')).includes(mbIn.id));
	equal('…and lands in Archive', await inBox('archive'), [mbIn.id]);
	equal('…and stays Starred', await inBox('starred'), [mbIn.id]);
	equal(
		'the Inbox unread count drops with it',
		(await mailboxCounts(db)).inboxUnread,
		unreadBefore - 1
	);
	equal(
		'search still works inside a mailbox',
		await inBox('archive', { query: 'mailbox@example' }),
		[mbIn.id]
	);
	equal(
		'the read filter still works inside a mailbox',
		await inBox('archive', { filter: 'read' }),
		[]
	);

	await touchThreadForNewMessage(db, mbIn.id, at(30));
	check(
		'new mail brings an archived thread back to the Inbox',
		(await inBox('inbox')).includes(mbIn.id)
	);
	await archiveThreads(db, [mbIn.id]);
	await unarchiveThreads(db, [mbIn.id]);
	check('unarchive returns it to the Inbox', (await inBox('inbox')).includes(mbIn.id));

	await archiveThreads(db, [mbIn.id]);
	await trashThreads(db, [mbIn.id, mbSent.id]);
	equal(
		'Trash holds the trashed threads',
		(await inBox('trash')).sort(),
		[mbIn.id, mbSent.id].sort()
	);
	equal('a trashed thread leaves Archive', await inBox('archive'), []);
	equal('…and Starred', await inBox('starred'), []);
	equal('…and Sent', await inBox('sent'), []);
	await restoreThreads(db, [mbIn.id]);
	equal('restore returns an archived thread to the Archive', await inBox('archive'), [mbIn.id]);

	await touchThreadForNewMessage(db, mbSent.id, at(31));
	check(
		'new mail brings a trashed thread back to the Inbox',
		(await inBox('inbox')).includes(mbSent.id)
	);
	await trashThreads(db, [mbSent.id]);
	await touchThreadForSentMessage(db, mbSent.id, at(31));
	equal('a sent message takes its thread out of Trash', await inBox('trash'), []);

	await markThreadsRead(db, [mbIn.id]);
	equal('mark read clears the thread flag', (await getThreadById(db, mbIn.id))?.isRead, true);
	equal('mark unread reports the thread', await markThreadsUnread(db, [mbIn.id]), 1);
	equal('mark unread sets the thread flag', (await getThreadById(db, mbIn.id))?.isRead, false);
	const mbInEmails = await listThreadEmails(db, mbIn.id);
	equal(
		'…by marking only the newest visible email unread',
		mbInEmails.map((row) => row.isRead),
		[true, false]
	);

	equal(
		'delete forever refuses a thread that is not in Trash',
		(await deleteThreadsForever(db, [mbGone.id])).deletedThreadIds,
		[]
	);
	check('…and it still exists', (await getThreadById(db, mbGone.id)) !== undefined);
	await trashThreads(db, [mbGone.id]);
	const purged = await deleteThreadsForever(db, [mbGone.id]);
	equal('delete forever removes a trashed thread', purged.deletedThreadIds, [mbGone.id]);
	equal('…and hands back its R2 keys', purged.orphanedObjectKeys, [`${stamp}/purge-key`]);
	check('the thread row is gone', (await getThreadById(db, mbGone.id)) === undefined);
	equal(
		'its emails are gone',
		(await db.select().from(emails).where(eq(emails.threadId, mbGone.id))).length,
		0
	);
	equal(
		'its attachment rows are gone',
		(await db.select().from(attachments).where(eq(attachments.id, goneAttachment.id))).length,
		0
	);
	await trashThreads(db, [mbSent.id]);
	const emptied = await deleteThreadsForever(db, 'all-trash');
	check('empty trash removes everything in Trash', emptied.deletedThreadIds.includes(mbSent.id));
	check('…and nothing that is not', (await getThreadById(db, mbIn.id)) !== undefined);

	// The live inbox's pulse (US-M08).
	const pulse = await mailPulse(db, { threadId: mbIn.id });
	equal(
		'pulse: the unread count agrees with mailboxCounts',
		pulse.inboxUnread,
		(await mailboxCounts(db)).inboxUnread
	);
	equal('pulse: a first poll (no since) reports nothing new', pulse.newCount, 0);
	equal(
		'pulse: the open thread counts its visible messages',
		pulse.thread?.visible,
		(await listThreadEmails(db, mbIn.id)).length
	);
	equal(
		'pulse: nothing is newer than the cursor',
		(await mailPulse(db, { since: pulse.cursor })).newCount,
		0
	);
	const visibleInbound = (
		await db.select({ id: emails.id }).from(emails).where(eq(emails.direction, 'inbound'))
	).length;
	check(
		'pulse: since=0 counts visible inbound mail',
		(await mailPulse(db, { since: 0 })).newCount <= visibleInbound
	);
	equal(
		'pulse: same state, same marker',
		(await mailPulse(db, { threadId: mbIn.id })).marker,
		pulse.marker
	);
	// New activity on a thread (it also un-archives and marks it unread).
	await touchThreadForNewMessage(db, mbIn.id, new Date(Date.now() + 60_000));
	check(
		'pulse: the marker moves with new thread activity',
		(await mailPulse(db, { threadId: mbIn.id })).marker !== pulse.marker
	);
	// The cursor survives Delete forever (review of US-M08): the newest inbound email is
	// purged, then mail arrives. With a rowid cursor SQLite reused the purged row's rowid and
	// the arrival compared equal to the old cursor.
	{
		const base = Date.now() + 120_000;
		const mk = async (id: string, at: number, trashed: boolean) => {
			await db.insert(threads).values({
				id,
				subject: `pulse-cursor ${id}`,
				lastMessageAt: new Date(at),
				trashedAt: trashed ? new Date(at) : null
			});
			threadIds.push(id);
			await db.insert(emails).values({
				id: `${id}-e`,
				threadId: id,
				messageId: `<${id}@pulse.example>`,
				direction: 'inbound',
				fromEmail: 'pulse@example.org',
				toEmails: ['owner@example.com'],
				subject: 'pulse',
				receivedAt: new Date(at),
				createdAt: new Date(at)
			});
		};
		const doomed = `pulse-doomed-${crypto.randomUUID()}`;
		await mk(doomed, base, true);
		const before = (await mailPulse(db)).cursor;
		await deleteThreadsForever(db, [doomed]);
		const next = `pulse-next-${crypto.randomUUID()}`;
		await mk(next, base + 1, false);
		equal(
			'pulse: mail arriving after the newest email was deleted forever still counts as new',
			(await mailPulse(db, { since: before })).newCount,
			1
		);
		// A fractional created_at (the SQL default can store one) still yields a cursor
		// the endpoint accepts, and that email isn't new again after it.
		await db.run(sql`update ${emails} set created_at = ${base + 1.6} where thread_id = ${next}`);
		const frac = (await mailPulse(db)).cursor;
		equal(
			'pulse: a fractional created_at gives a whole-ms cursor',
			parsePulseSince(String(frac)),
			frac
		);
		equal(
			'pulse: …and that email is not new after it',
			(await mailPulse(db, { since: frac })).newCount,
			0
		);
		await db.delete(emails).where(eq(emails.threadId, next));
	}
	equal(
		'pulse helpers: since parses digits only',
		[parsePulseSince('12'), parsePulseSince('-1'), parsePulseSince('x')],
		[12, null, null]
	);
	equal('pulse helpers: thread ids are bounded', parsePulseThread('a'.repeat(65)), null);
	equal(
		'pulse helpers: backoff doubles and caps',
		[pulseDelay(0), pulseDelay(1), pulseDelay(9)],
		[30_000, 60_000, 300_000]
	);
	equal(
		'pulse helpers: the title count is replaced, and dropped at zero',
		[
			titleWithUnread('(3) Inbox', 4),
			titleWithUnread('(3) Inbox', 0),
			titleWithUnread('Inbox', 1000)
		],
		['(4) Inbox', 'Inbox', '(999+) Inbox']
	);
} finally {
	if (attachmentIds.length > 0) {
		await db.delete(attachments).where(inArray(attachments.id, attachmentIds));
	}
	if (emailIds.length > 0) {
		await db.delete(emails).where(inArray(emails.id, emailIds));
	}
	if (threadIds.length > 0) {
		await db.delete(threads).where(inArray(threads.id, threadIds));
	}
	client.close();
}

console.log(`${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exit(1);
