// Standalone smoke test for the outbound send path (US-H02): the minted
// `Message-ID`, and `storeSentEmail` against the live Turso DB.
//
// Run with:
//   npm run dev:run -- npx tsx src/lib/server/outbound/verify-outbound-send.mts
// (local database and fakes, US-K01; `node --env-file=.env …` would run it against production)
//
// Same shape as `src/lib/server/db/verify-inbox-list.mts`: the pure half runs on
// fixtures, the write half seeds into the live database (there is no separate
// test database), and the `finally` block deletes every row it created in
// emails → threads → contacts order because the remote connection enforces FKs.
//
// The Resend call itself is deliberately *not* exercised here — a verification
// script that sends real mail on every run is a script nobody runs. Delivery is
// proved in `docs/demos/US-H02.md` against the real API.
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { inArray, like } from 'drizzle-orm';
import * as schema from '../db/schema.js';
import { attachments, contacts, drafts, emails, threads } from '../db/schema.js';
import { countDrafts, deleteDraft, getDraftById, listDrafts, saveDraft } from '../db/drafts.js';
import type { Database } from '../db/types.js';
import { getAttachmentsByEmailId } from '../db/attachments.js';
import { getThreadById, getVisibleEmailById, listThreadEmails } from '../db/emails.js';
import { listInboxThreads } from '../db/inbox.js';
import { newOutboundMessageId, senderDomain } from './message-id.js';
import {
	outboundObjectKey,
	loadForwardedAttachments,
	storeOutboundAttachments,
	MAX_ATTACHMENT_TOTAL_BYTES
} from './attachments.js';
import {
	discardPendingAttachments,
	loadPendingAttachments,
	loadedTotalBytes,
	pendingAttachmentKey,
	pendingUploadId
} from './uploads.js';
import { storeSentEmail } from './store.js';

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
// Pure: the minted Message-ID
// ---------------------------------------------------------------------------

console.log('newOutboundMessageId / senderDomain');
equal('takes the domain of the sending address', senderDomain('casey@Example.COM'), 'example.com');
equal(
	'takes the last @ so a quoted local part cannot steal the domain',
	senderDomain('"weird@local"@example.com'),
	'example.com'
);
check(
	'rejects an address with no domain',
	(() => {
		try {
			senderDomain('nope');
			return false;
		} catch {
			return true;
		}
	})()
);

const minted = newOutboundMessageId('owner@example.com');
check(
	'is angle-bracketed <uuid@domain>, the form In-Reply-To arrives in',
	/^<[0-9a-f-]{36}@example\.com>$/.test(minted),
	minted
);
check('is unique per call', newOutboundMessageId('a@b.com') !== newOutboundMessageId('a@b.com'));

// ---------------------------------------------------------------------------
// storeSentEmail against the live DB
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

const stamp = `outbound-verify-${process.pid}`;
// A throwaway domain, never a real correspondent's — the `finally` deletes
// contacts by this suffix.
const recipientDomain = `${stamp}.example`;
const threadIds: string[] = [];
const emailIds: string[] = [];
// Deleted before the emails they hang off — the remote connection enforces FKs.
const attachmentIds: string[] = [];
const draftIds: string[] = [];

const sender = 'owner@example.com';
const sentAt = new Date('2020-01-02T00:00:00.000Z');

try {
	console.log('storeSentEmail — live DB');

	const first = await storeSentEmail(
		db,
		{
			messageId: newOutboundMessageId(sender),
			inReplyTo: null,
			threadId: null,
			fromEmail: sender,
			toEmails: [`alice@${recipientDomain}`],
			ccEmails: [`bob@${recipientDomain}`],
			subject: `Re: ${stamp} hello there`,
			bodyText: 'first line\nsecond line'
		},
		sentAt
	);
	threadIds.push(first.email.threadId);
	emailIds.push(first.email.id);

	check('a message with no thread starts one', first.threadCreated);
	equal('the row is outbound', first.email.direction, 'outbound');
	check('the row is read — the owner wrote it', first.email.isRead);
	check('the row is not deleted', !first.email.isDeleted);
	equal('the recipients are stored as given', first.email.toEmails, [`alice@${recipientDomain}`]);
	equal('cc is stored', first.email.ccEmails, [`bob@${recipientDomain}`]);
	equal('bcc is an empty list, never null', first.email.bccEmails, []);
	equal('the body is stored as text', first.email.bodyText, 'first line\nsecond line');
	equal('no HTML part is invented', first.email.bodyHtml, null);
	equal('received_at is the send time (the inbox sort key)', +first.email.receivedAt, +sentAt);

	const firstThread = await getThreadById(db, first.email.threadId);
	equal(
		'the thread subject is normalized, so a reply to this message can match it',
		firstThread?.subject,
		`${stamp.toLowerCase()} hello there`
	);
	check('a thread of only sent mail is read', firstThread?.isRead === true);
	equal('the thread sorts at the send time', +(firstThread?.lastMessageAt ?? 0), +sentAt);

	const seededContacts = await db
		.select()
		.from(contacts)
		.where(like(contacts.email, `%@${recipientDomain}`));
	equal('a contact is upserted per recipient, To and Cc alike (FR-5)', seededContacts.length, 2);
	check(
		'they are auto-created and nameless — compose drops display names',
		seededContacts.every((row) => row.autoCreated && row.name === null)
	);

	// A second send into the *same* thread, the shape US-H03 will use.
	const second = await storeSentEmail(
		db,
		{
			messageId: newOutboundMessageId(sender),
			inReplyTo: first.email.messageId,
			threadId: first.email.threadId,
			fromEmail: sender,
			toEmails: [`alice@${recipientDomain}`],
			ccEmails: [],
			subject: `Re: ${stamp} hello there`,
			bodyText: 'a reply'
		},
		new Date(sentAt.getTime() + 60_000)
	);
	emailIds.push(second.email.id);

	check('an explicit thread id is joined, not duplicated', !second.threadCreated);
	equal('both messages are in one thread', second.email.threadId, first.email.threadId);
	equal('the parent Message-ID is recorded', second.email.inReplyTo, first.email.messageId);
	equal(
		'the thread now holds both messages, oldest first',
		(await listThreadEmails(db, first.email.threadId)).map((row) => row.bodyText),
		['first line\nsecond line', 'a reply']
	);
	equal(
		'last_message_at moved forward to the newer send',
		+((await getThreadById(db, first.email.threadId))?.lastMessageAt ?? 0),
		sentAt.getTime() + 60_000
	);

	// An older send must not drag the thread back down the inbox order.
	const backdated = await storeSentEmail(
		db,
		{
			messageId: newOutboundMessageId(sender),
			inReplyTo: null,
			threadId: first.email.threadId,
			fromEmail: sender,
			toEmails: [`alice@${recipientDomain}`],
			ccEmails: [],
			subject: `Re: ${stamp} hello there`,
			bodyText: 'backdated'
		},
		new Date(sentAt.getTime() - 3_600_000)
	);
	emailIds.push(backdated.email.id);
	equal(
		'last_message_at only ever moves forward',
		+((await getThreadById(db, first.email.threadId))?.lastMessageAt ?? 0),
		sentAt.getTime() + 60_000
	);

	// The is_read recompute: an unread *inbound* sibling has to survive a send
	// into the same thread. Replying is not reading.
	const [unread] = await db
		.insert(emails)
		.values([
			{
				threadId: first.email.threadId,
				messageId: `<${stamp}-unread@invalid>`,
				direction: 'inbound' as const,
				fromEmail: `alice@${recipientDomain}`,
				toEmails: [sender],
				subject: `Re: ${stamp} hello there`,
				bodyText: 'unread inbound',
				isRead: false,
				receivedAt: sentAt
			}
		])
		.returning();
	emailIds.push(unread.id);

	const afterUnread = await storeSentEmail(
		db,
		{
			messageId: newOutboundMessageId(sender),
			inReplyTo: null,
			threadId: first.email.threadId,
			fromEmail: sender,
			toEmails: [`alice@${recipientDomain}`],
			ccEmails: [],
			subject: `Re: ${stamp} hello there`,
			bodyText: 'sent while a sibling is unread'
		},
		new Date(sentAt.getTime() + 120_000)
	);
	emailIds.push(afterUnread.email.id);
	check(
		'sending into a thread with an unread message leaves it unread',
		(await getThreadById(db, first.email.threadId))?.isRead === false
	);

	// The reply lookup (US-H03). `?replyTo=<id>` is the *only* thing the browser
	// supplies, so this one query decides the recipient, the subject, the quote,
	// the thread and the `In-Reply-To` of every reply — including its two refusals.
	console.log('getVisibleEmailById — the reply target (US-H03)');
	equal(
		'finds the message a reply is answering',
		(await getVisibleEmailById(db, first.email.id))?.messageId,
		first.email.messageId
	);
	equal('an unknown id is undefined, not a throw', await getVisibleEmailById(db, stamp), undefined);

	const [deletedParent] = await db
		.insert(emails)
		.values([
			{
				threadId: first.email.threadId,
				messageId: `<${stamp}-deleted@invalid>`,
				direction: 'inbound' as const,
				fromEmail: `alice@${recipientDomain}`,
				toEmails: [sender],
				subject: `Re: ${stamp} hello there`,
				bodyText: 'deleted parent',
				isDeleted: true,
				receivedAt: sentAt
			}
		])
		.returning();
	emailIds.push(deletedParent.id);
	equal(
		'a soft-deleted message is not a reply target — its text must not be quoted back out',
		await getVisibleEmailById(db, deletedParent.id),
		undefined
	);

	// Forwarded attachments (US-H04). R2 is stubbed — the point of the check is
	// the re-association (which rows point at which new keys, and what happens
	// when a copy fails), not the bucket, which `r2/verify.mts` covers.
	console.log('forwarded attachments (US-H04)');
	const bucket = new Map<string, Buffer>();
	const sourceKey = `inbound/${stamp}/att-1-report.pdf`;
	bucket.set(sourceKey, Buffer.from('%PDF-1.4 pretend'));
	const [sourceAttachment] = await db
		.insert(attachments)
		.values([
			{
				emailId: first.email.id,
				filename: 'Quarterly Report.pdf',
				contentType: 'application/pdf',
				sizeBytes: bucket.get(sourceKey)!.byteLength,
				r2ObjectKey: sourceKey
			}
		])
		.returning();
	attachmentIds.push(sourceAttachment.id);

	const loaded = await loadForwardedAttachments(db, first.email.id, {
		download: async (key) => {
			const bytes = bucket.get(key);
			if (!bytes) throw new Error(`no such object ${key}`);
			return bytes;
		}
	});
	equal('every attachment of the forwarded message is read', loaded.length, 1);
	equal('the filename travels unchanged', loaded[0].filename, 'Quarterly Report.pdf');
	equal('so does the content type', loaded[0].contentType, 'application/pdf');
	equal('the bytes are the stored object', loaded[0].bytes.toString(), '%PDF-1.4 pretend');
	equal(
		'a message with no attachments loads nothing',
		(
			await loadForwardedAttachments(db, second.email.id, {
				download: async () => {
					throw new Error('should not be called');
				}
			})
		).length,
		0
	);
	check(
		'a missing object throws rather than sending a forward with the file silently gone',
		await (async () => {
			try {
				await loadForwardedAttachments(db, first.email.id, {
					download: async () => {
						throw new Error('gone');
					}
				});
				return false;
			} catch {
				return true;
			}
		})()
	);

	const forwarded = await storeSentEmail(
		db,
		{
			messageId: newOutboundMessageId(sender),
			inReplyTo: null,
			// A forward starts a new thread — the recipient is new.
			threadId: null,
			fromEmail: sender,
			toEmails: [`carol@${recipientDomain}`],
			ccEmails: [],
			subject: `Fwd: ${stamp} hello there`,
			bodyText: 'passing this along'
		},
		new Date(sentAt.getTime() + 180_000)
	);
	threadIds.push(forwarded.email.threadId);
	emailIds.push(forwarded.email.id);
	check('a forward does not join the original thread', forwarded.threadCreated);
	check(
		'…so it is a different thread from the message it forwards',
		forwarded.email.threadId !== first.email.threadId
	);

	const copied = await storeOutboundAttachments(db, forwarded.email.id, loaded, {
		upload: async (key, body) => bucket.set(key, body)
	});
	attachmentIds.push(...copied.stored.map((row) => row.id));
	equal('the copy is recorded against the new message', copied.stored.length, 1);
	equal('nothing failed', copied.failed, []);
	check(
		'the copy has its own object key — the two rows never share one blob',
		copied.stored[0].r2ObjectKey !== sourceKey
	);
	equal(
		'the key is namespaced by the new email and the source attachment',
		copied.stored[0].r2ObjectKey,
		outboundObjectKey(forwarded.email.id, loaded[0])
	);
	check('the bytes were written under that key', bucket.has(copied.stored[0].r2ObjectKey));
	equal(
		'the original attachment row is untouched',
		(await getAttachmentsByEmailId(db, first.email.id)).length,
		1
	);
	equal(
		'the forwarded message shows the file to the owner too',
		(await getAttachmentsByEmailId(db, forwarded.email.id)).map((row) => row.filename),
		['Quarterly Report.pdf']
	);

	// The post-send half is best-effort: the mail is already out, so a failed copy
	// is reported, not thrown, and the orphaned object is swept.
	const removed: string[] = [];
	const failedCopy = await storeOutboundAttachments(
		db,
		// An email id no row exists for, so the insert violates the FK.
		`${stamp}-nonexistent`,
		loaded,
		{
			upload: async (key, body) => bucket.set(key, body),
			remove: async (key) => {
				removed.push(key);
				bucket.delete(key);
			}
		}
	);
	equal('a failed copy is reported, not thrown', failedCopy.failed, [loaded[0].sourceId]);
	equal('and nothing is claimed as stored', failedCopy.stored.length, 0);
	equal('the orphaned object is swept out of the bucket', removed.length, 1);

	// Picked attachments (US-H05). R2 is stubbed again — what matters here is that
	// the *send* takes nothing about a browser-uploaded file on trust except the
	// key it validated and the name it sanitized.
	console.log('picked attachments (US-H05)');
	const uploadId = '1e6a2f34-5b7c-4d8e-9f01-23456789abcd';
	const pendingKey = pendingAttachmentKey(uploadId, 'Notes 2026.txt');
	equal(
		'a pending key is namespaced by the upload id, with the name as decoration only',
		pendingKey,
		`outbound/pending/${uploadId}/notes-2026.txt`
	);
	equal('and the id reads back out of it', pendingUploadId(pendingKey), uploadId);
	bucket.set(pendingKey, Buffer.from('some notes'));

	const picked = await loadPendingAttachments([{ key: pendingKey, filename: 'Notes 2026.txt' }], {
		head: async (key) => ({
			sizeBytes: bucket.get(key)?.byteLength ?? 0,
			contentType: 'text/plain'
		}),
		download: async (key) => {
			const bytes = bucket.get(key);
			if (!bytes) throw new Error(`no such object ${key}`);
			return bytes;
		}
	});
	equal('the picked file is read', picked.length, 1);
	equal('its display name is the one the form supplied', picked[0].filename, 'Notes 2026.txt');
	equal('its content type comes from R2, not the form', picked[0].contentType, 'text/plain');
	equal('the bytes are the uploaded object', picked[0].bytes.toString(), 'some notes');
	equal('and the source id is the upload id', picked[0].sourceId, uploadId);
	equal('the loaded total is the sum of the bytes', loadedTotalBytes(picked), 10);

	check(
		'a key the app never minted is refused before it ever reaches R2',
		await (async () => {
			try {
				await loadPendingAttachments([{ key: sourceKey, filename: 'stolen.pdf' }], {
					head: async () => {
						throw new Error('should not be called');
					},
					download: async () => {
						throw new Error('should not be called');
					}
				});
				return false;
			} catch {
				return true;
			}
		})()
	);
	check(
		'a vanished upload throws rather than sending a message with the file silently gone',
		await (async () => {
			try {
				await loadPendingAttachments([{ key: pendingKey, filename: 'x' }], {
					head: async () => {
						throw new Error('no such object');
					},
					download: async () => Buffer.alloc(0)
				});
				return false;
			} catch {
				return true;
			}
		})()
	);
	check(
		'R2’s size is what the limit is enforced against — an understating form buys nothing',
		await (async () => {
			let downloaded = false;
			try {
				await loadPendingAttachments([{ key: pendingKey, filename: 'x' }], {
					head: async () => ({
						sizeBytes: MAX_ATTACHMENT_TOTAL_BYTES + 1,
						contentType: 'text/plain'
					}),
					download: async () => {
						downloaded = true;
						return Buffer.alloc(0);
					}
				});
				return false;
			} catch {
				// And it is refused before any transfer: the check runs over the HEADs.
				return !downloaded;
			}
		})()
	);
	check(
		'the limit is per message, so a forward’s files leave less room for picked ones',
		await (async () => {
			try {
				await loadForwardedAttachments(
					db,
					first.email.id,
					{ download: async () => Buffer.alloc(0) },
					MAX_ATTACHMENT_TOTAL_BYTES
				);
				return false;
			} catch {
				return true;
			}
		})()
	);

	// After the send, the pending copy is redundant: `storeOutboundAttachments`
	// has written the message's own copy under its own key.
	const pendingCopy = await storeOutboundAttachments(db, forwarded.email.id, picked, {
		upload: async (key, body) => bucket.set(key, body)
	});
	attachmentIds.push(...pendingCopy.stored.map((row) => row.id));
	equal('the picked file is recorded against the sent message', pendingCopy.stored.length, 1);
	check(
		'under this message’s own key, not the pending one',
		pendingCopy.stored[0].r2ObjectKey !== pendingKey
	);
	await discardPendingAttachments([pendingKey], async (key) => bucket.delete(key));
	check('and the pending object is swept once it is redundant', !bucket.has(pendingKey));
	check('while the message’s own copy stays', bucket.has(pendingCopy.stored[0].r2ObjectKey));
	await discardPendingAttachments([pendingKey], async () => {
		throw new Error('R2 is down');
	});
	check('a failed sweep is swallowed — the mail is already out', true);

	// -------------------------------------------------------------------------
	// US-M03: Bcc is stored, and drafts round-trip
	// -------------------------------------------------------------------------
	console.log('Bcc (US-M03)');
	const blind = await storeSentEmail(
		db,
		{
			messageId: newOutboundMessageId(sender),
			inReplyTo: null,
			threadId: null,
			fromEmail: sender,
			toEmails: [`alice@${recipientDomain}`],
			ccEmails: [],
			bccEmails: [`hidden@${recipientDomain}`],
			subject: `${stamp} blind copy`,
			bodyText: 'bcc'
		},
		sentAt
	);
	threadIds.push(blind.email.threadId);
	emailIds.push(blind.email.id);
	equal('the Bcc is stored on the owner’s copy', blind.email.bccEmails, [
		`hidden@${recipientDomain}`
	]);
	const hiddenContact = await db
		.select()
		.from(contacts)
		.where(like(contacts.email, `hidden@${recipientDomain}`));
	check('and the Bcc’d person becomes a contact', hiddenContact.length === 1);
	const noBcc = await getVisibleEmailById(db, first.email.id);
	equal('a send with no Bcc stores an empty list', noBcc?.bccEmails, []);

	console.log('drafts (US-M03)');
	const draftId = crypto.randomUUID();
	draftIds.push(draftId);
	const draftKey = pendingAttachmentKey(crypto.randomUUID(), 'plan.txt');
	const countBefore = await countDrafts(db);
	const firstSave = await saveDraft(
		db,
		{
			id: draftId,
			to: 'half@',
			cc: '',
			bcc: '',
			subject: `${stamp} draft`,
			body: 'v1',
			mode: 'reply',
			sourceEmailId: first.email.id,
			attachments: [{ key: draftKey, filename: 'plan.txt', sizeBytes: 9 }]
		},
		new Date('2020-01-03T00:00:00.000Z')
	);
	check('the first save creates the row', firstSave.created);
	equal('the count follows', await countDrafts(db), countBefore + 1);
	const secondSave = await saveDraft(
		db,
		{
			id: draftId,
			to: 'half@x.example',
			cc: '',
			bcc: 'b@x.example',
			subject: `${stamp} draft`,
			body: 'v2',
			mode: 'reply',
			sourceEmailId: first.email.id,
			attachments: []
		},
		new Date('2020-01-03T00:01:00.000Z')
	);
	check('a second save of the same id updates rather than inserts', !secondSave.created);
	equal('and the count does not move', await countDrafts(db), countBefore + 1);
	const reread = await getDraftById(db, draftId);
	equal(
		'the row holds the latest text, raw as typed',
		[reread?.toText, reread?.bccText, reread?.body],
		['half@x.example', 'b@x.example', 'v2']
	);
	equal('its context survives', [reread?.mode, reread?.sourceEmailId], ['reply', first.email.id]);
	equal(
		'created_at stays the first save’s, updated_at moves',
		[reread?.createdAt.toISOString(), reread?.updatedAt.toISOString()],
		['2020-01-03T00:00:00.000Z', '2020-01-03T00:01:00.000Z']
	);
	const listedDrafts = await listDrafts(db);
	check(
		'the list contains it',
		listedDrafts.some((row) => row.id === draftId)
	);
	const removedDraft = await deleteDraft(db, draftId);
	equal('deleting returns what was deleted', removedDraft?.id, draftId);
	check('and it is gone', (await getDraftById(db, draftId)) === undefined);
	check('deleting again is not an error', (await deleteDraft(db, draftId)) === undefined);

	// And the whole point of storing the row: it shows up in the inbox.
	const listed = (await listInboxThreads(db)).find((row) => row.threadId === first.email.threadId);
	check('the thread appears in the inbox list', listed !== undefined);
	equal('its preview is the newest message', listed?.bodyText, 'sent while a sibling is unread');
} finally {
	if (draftIds.length > 0) {
		await db.delete(drafts).where(inArray(drafts.id, draftIds));
	}
	if (attachmentIds.length > 0) {
		await db.delete(attachments).where(inArray(attachments.id, attachmentIds));
	}
	if (emailIds.length > 0) {
		await db.delete(emails).where(inArray(emails.id, emailIds));
	}
	if (threadIds.length > 0) {
		await db.delete(threads).where(inArray(threads.id, threadIds));
	}
	await db.delete(contacts).where(like(contacts.email, `%@${recipientDomain}`));
	client.close();
}

console.log(`${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exit(1);
