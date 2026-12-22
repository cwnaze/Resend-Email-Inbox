// Drizzle schema for the Custom Email Inbox database.
//
// Full data model per tasks/prd-data-model.md (US-D01): contacts, threads,
// emails, attachments, auth_codes, sessions.
//
// SQLite/libSQL has no native boolean or JSON type: booleans are stored as
// `integer` with `{ mode: 'boolean' }`, address lists as JSON-encoded text
// columns (`text({ mode: 'json' })`), and timestamps as unix milliseconds
// (`integer` with `{ mode: 'timestamp_ms' }`), per the Data Model PRD's
// Technical Considerations.

import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const contacts = sqliteTable(
	'contacts',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		email: text('email').notNull(),
		name: text('name'),
		autoCreated: integer('auto_created', { mode: 'boolean' }).notNull().default(true),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch('subsec') * 1000)`),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch('subsec') * 1000)`)
	},
	(table) => [uniqueIndex('contacts_email_unique').on(table.email)]
);

export const threads = sqliteTable(
	'threads',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		subject: text('subject').notNull(),
		lastMessageAt: integer('last_message_at', { mode: 'timestamp_ms' }).notNull(),
		isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch('subsec') * 1000)`),
		// Mailbox state (US-M01). Thread-level, like `is_read`: the mailboxes
		// (`lib/inbox/mailbox.ts`) are views over these three columns, never a
		// copy of the thread. Both timestamps are null when the thread is not in
		// that state; `trashed_at` does not clear `archived_at`, so restoring a
		// thread from Trash puts it back exactly where it was.
		// `sql\`false\``, never `.default(false)`, on a NOT NULL column added to an existing
		// table: drizzle-kit reads a `false` default as "no default" and its push then
		// plans `DELETE FROM threads` to satisfy NOT NULL (run silently under --force).
		// See docs/notes/infrastructure.md.
		isStarred: integer('is_starred', { mode: 'boolean' })
			.notNull()
			.default(sql`false`),
		archivedAt: integer('archived_at', { mode: 'timestamp_ms' }),
		trashedAt: integer('trashed_at', { mode: 'timestamp_ms' })
	},
	(table) => [
		index('threads_last_message_at_idx').on(table.lastMessageAt),
		index('threads_trashed_at_idx').on(table.trashedAt)
	]
);

export const emails = sqliteTable(
	'emails',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		threadId: text('thread_id')
			.notNull()
			.references(() => threads.id),
		messageId: text('message_id').notNull(),
		inReplyTo: text('in_reply_to'),
		direction: text('direction', { enum: ['inbound', 'outbound'] }).notNull(),
		fromEmail: text('from_email').notNull(),
		fromName: text('from_name'),
		toEmails: text('to_emails', { mode: 'json' }).notNull().$type<string[]>(),
		ccEmails: text('cc_emails', { mode: 'json' }).$type<string[]>(),
		bccEmails: text('bcc_emails', { mode: 'json' }).$type<string[]>(),
		subject: text('subject').notNull(),
		bodyText: text('body_text'),
		bodyHtml: text('body_html'),
		isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
		isDeleted: integer('is_deleted', { mode: 'boolean' }).notNull().default(false),
		receivedAt: integer('received_at', { mode: 'timestamp_ms' }).notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch('subsec') * 1000)`)
	},
	(table) => [
		uniqueIndex('emails_message_id_unique').on(table.messageId),
		index('emails_thread_id_idx').on(table.threadId),
		index('emails_is_read_is_deleted_idx').on(table.isRead, table.isDeleted),
		// The live inbox's 30s pulse (US-M08): "visible inbound mail newer than the
		// cursor" and "the newest such email" both read this index, not the table.
		index('emails_pulse_idx').on(table.direction, table.isDeleted, table.createdAt)
	]
);

export const attachments = sqliteTable(
	'attachments',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		emailId: text('email_id')
			.notNull()
			.references(() => emails.id),
		filename: text('filename').notNull(),
		contentType: text('content_type').notNull(),
		sizeBytes: integer('size_bytes').notNull(),
		r2ObjectKey: text('r2_object_key').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch('subsec') * 1000)`)
	},
	(table) => [index('attachments_email_id_idx').on(table.emailId)]
);

export const authCodes = sqliteTable(
	'auth_codes',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		codeHash: text('code_hash').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch('subsec') * 1000)`),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
		usedAt: integer('used_at', { mode: 'timestamp_ms' }),
		attemptCount: integer('attempt_count').notNull().default(0)
	},
	(table) => [index('auth_codes_expires_at_idx').on(table.expiresAt)]
);

export const sessions = sqliteTable(
	'sessions',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		tokenHash: text('token_hash').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch('subsec') * 1000)`),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [uniqueIndex('sessions_token_hash_unique').on(table.tokenHash)]
);

/**
 * Compose drafts (US-M03): what the owner was writing, autosaved while they write.
 *
 * Additive and standalone on purpose — no FK to `emails`. `source_email_id` is the
 * message a reply/forward draft answers, but that message can be soft-deleted (or
 * removed outright) while the draft waits, and a draft must outlive its parent the
 * way a send does: resuming a draft whose parent is gone opens it as a new message
 * (the compose load's `loadParent` already degrades that way). The recipient fields
 * are the **raw text as typed**, not parsed lists: a draft is by definition not yet
 * valid, and parsing would drop the half-typed address the owner comes back to
 * finish. `attachments` is the picked files' `PendingAttachment[]` (keys under
 * `outbound/pending/`, already in R2 — the direct-upload design means a draft only
 * has to remember the keys).
 */
export const drafts = sqliteTable(
	'drafts',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		toText: text('to_text').notNull().default(''),
		ccText: text('cc_text').notNull().default(''),
		bccText: text('bcc_text').notNull().default(''),
		subject: text('subject').notNull().default(''),
		body: text('body').notNull().default(''),
		/** How the compose screen was opened; null for a new message. */
		mode: text('mode', { enum: ['reply', 'replyAll', 'forward'] }),
		sourceEmailId: text('source_email_id'),
		attachments: text('attachments', { mode: 'json' })
			.notNull()
			.$type<{ key: string; filename: string; sizeBytes: number }[]>()
			.default(sql`'[]'`),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch('subsec') * 1000)`),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch('subsec') * 1000)`)
	},
	(table) => [index('drafts_updated_at_idx').on(table.updatedAt)]
);
