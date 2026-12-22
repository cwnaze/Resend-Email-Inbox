// The compose screen's load (US-H01, tasks/prd-feature-compose.md).
//
// Auth for the *render* is already guaranteed by `(app)/+layout.server.ts`, the
// single session choke point for this route group, so the load deliberately has
// no second check. The action below is a different matter — see its comment.
import { fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import type { Actions, PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { listContactsForSuggestions } from '$lib/server/db/contacts';
import { getVisibleEmailById, type Email } from '$lib/server/db/emails';
import {
	validateComposeDraft,
	type ComposeDraft,
	type ComposeValidation
} from '$lib/compose/addresses';
import {
	forwardBody,
	forwardSubject,
	replyAllRecipients,
	replyBody,
	replyRecipients,
	replySubject
} from '$lib/compose/reply';
import {
	absoluteTime,
	addressListLabel,
	bodyPlainText,
	formatFileSize,
	senderLabel
} from '$lib/inbox/format';
import { validateSession } from '$lib/server/auth/session';
import { getAttachmentsByEmailId } from '$lib/server/db/attachments';
import { getOutboundSender, sendOutboundEmail } from '$lib/server/email/resend';
import { getInboxName } from '$lib/server/mail-identity';
import { newOutboundMessageId } from '$lib/server/outbound/message-id';
import {
	AttachmentsTooLargeError,
	loadForwardedAttachments,
	storeOutboundAttachments,
	MAX_ATTACHMENT_TOTAL_BYTES,
	type OutboundAttachment
} from '$lib/server/outbound/attachments';
import {
	discardPendingAttachments,
	loadedTotalBytes,
	loadPendingAttachments,
	pendingUploadId
} from '$lib/server/outbound/uploads';
import { parsePendingAttachments, type PendingAttachment } from '$lib/compose/attachments';
import { storeSentEmail } from '$lib/server/outbound/store';
import { deleteFromR2, downloadFromR2, headR2Object, uploadToR2 } from '$lib/server/r2';
import { isDraftId, type DraftMode } from '$lib/compose/drafts';
import { deleteDraft, getDraftById, type Draft } from '$lib/server/db/drafts';
import { setComposeFlash } from '$lib/server/outbound/flash';

/**
 * One shape for every outcome, success and failure alike.
 *
 * `ActionData` is a union of whatever the action can return, and a page that
 * reads `form?.errors` off a union whose success member has no `errors` does not
 * typecheck. Keeping the members structurally identical (optional fields rather
 * than different shapes) is what lets the page read the result without narrowing
 * gymnastics — worth doing here because US-H02 adds more outcomes to it.
 */
type ComposeResult = {
	/** Always echoed, so no failure path can lose typed content (FR-4). */
	draft: ComposeDraft;
	/**
	 * The files the owner had picked, echoed back for the same reason the draft is
	 * (US-H05). The objects are already in R2 and the form is a plain POST, so
	 * without this a refused send would leave the browser re-rendering an empty
	 * attachment list next to uploads it can no longer name — the owner would have
	 * to pick every file again. Cleared on success, like the draft.
	 */
	attachments?: PendingAttachment[];
	errors?: ComposeValidation['errors'];
	/** A whole-form failure, as opposed to a per-field validation message. */
	error?: string;
};
// A *successful* send is not in this shape at all any more (US-M03): it redirects
// to where the owner was working and says "Sent" there, in a one-shot notice
// (`server/outbound/flash.ts`). Every outcome that keeps the owner on this screen
// is a failure, and every one of them echoes the draft.

/**
 * How this compose screen was opened: from scratch, from Reply (US-H03), or from
 * Forward (US-H04).
 *
 * Two query parameters rather than a `mode=` plus a shared id, because the two
 * links are written independently in `ThreadMessage.svelte` and a shared id with
 * a separate mode flag can arrive half-specified. If both are somehow present,
 * `replyTo` wins — one deterministic answer beats an error page for a URL only a
 * hand-edit can produce.
 */
type ComposeMode = DraftMode;

function composeSource(url: URL): { mode: ComposeMode; emailId: string } | null {
	const replyTo = url.searchParams.get('replyTo');
	if (replyTo) return { mode: 'reply', emailId: replyTo };
	// Reply all (US-M03) is Reply with a wider pre-fill; it ranks just below it.
	const replyAll = url.searchParams.get('replyAll');
	if (replyAll) return { mode: 'replyAll', emailId: replyAll };
	const forwardOf = url.searchParams.get('forwardOf');
	if (forwardOf) return { mode: 'forward', emailId: forwardOf };
	return null;
}

/**
 * Which draft this screen is, and what it answers (US-M03).
 *
 * `?draft=<id>` rides beside `?replyTo=`/`?forwardOf=` in both the page URL and
 * the form's action URL, for the reason the source id does. A *saved* draft's own
 * `mode`/`source_email_id` outrank the URL: resuming from the Drafts list opens
 * `/compose?draft=<id>` with nothing else, and the row is the one place that
 * remembers it was a reply. A draft id whose row does not exist (never saved yet,
 * or discarded in another tab) is still this screen's id — the next autosave
 * writes it — and the URL's source stands.
 */
async function resolveCompose(url: URL): Promise<{
	draftId: string | null;
	saved: Draft | null;
	source: { mode: ComposeMode; emailId: string } | null;
}> {
	const param = url.searchParams.get('draft');
	const draftId = isDraftId(param) ? param : null;
	const saved = draftId ? ((await getDraftById(db, draftId)) ?? null) : null;
	const source =
		saved?.mode && saved.sourceEmailId
			? { mode: saved.mode, emailId: saved.sourceEmailId }
			: composeSource(url);
	return { draftId, saved, source };
}

/**
 * The message a reply is answering or a forward is passing on, looked up from
 * `?replyTo=<email id>` (US-H03) / `?forwardOf=<email id>` (US-H04).
 *
 * **The id is the only thing the browser gets to choose**, and the *only* thing
 * it can choose. Every value that follows from it — the recipient, the subject,
 * the quoted text, the thread the send joins, the `In-Reply-To` it cites — is
 * read from the row here, in both the load *and* the action. Round-tripping any
 * of them through a hidden input would let a POST name one message's thread
 * while quoting another's, and `threadId` in particular is what decides where a
 * sent message lands: accepting it from a form is accepting "file this reply in
 * whatever thread the client says".
 *
 * Missing or unknown id → null, not a 404: `?replyTo=` naming a message that was
 * deleted between the thread render and the click should open the ordinary
 * compose screen (the owner can still write to whoever they meant), not an error
 * page.
 */
async function loadParent(emailId: string | null): Promise<Email | null> {
	if (!emailId) return null;
	return (await getVisibleEmailById(db, emailId)) ?? null;
}

/**
 * The inbox's own address for leaving "me" out of a reply's recipients, or `''`
 * when INBOX_EMAIL is missing or malformed. Opening a reply must not become an
 * error page over configuration: the draft just keeps every address, and the send
 * action is what refuses (with the draft intact) until the setting is fixed.
 */
function ownAddressForReply(): string {
	try {
		return getOutboundSender();
	} catch (error) {
		console.error('reply draft could not read the inbox address:', error);
		return '';
	}
}

/** The pre-filled draft for a reply to `parent` (US-H03, FR-2). */
function replyDraft(parent: Email): ComposeDraft {
	return {
		to: replyRecipients(parent, ownAddressForReply()).join(', '),
		// Cc is deliberately *not* carried over. "Reply", not "Reply all": silently
		// re-addressing everyone the original copied is the one mistake in a mail
		// client that cannot be taken back, and the Cc field is one click away.
		cc: '',
		bcc: '',
		subject: replySubject(parent.subject),
		body: replyBody({
			sender: senderLabel(parent.fromName, parent.fromEmail),
			timestamp: absoluteTime(parent.receivedAt),
			// The same plain-text rendering the thread view shows, HTML-only bodies
			// included — quoting raw markup into a plain-text send would paste tags
			// into the reply.
			body: bodyPlainText(parent.bodyText, parent.bodyHtml)
		})
	};
}

/**
 * The pre-filled draft for Reply all (US-M03): Reply's subject and quote, with
 * every other recipient of the original copied (`replyAllRecipients`, which
 * drops the owner's own address). A separate, explicit link — Reply stays
 * Reply-to-sender-only, for the reason `replyDraft` gives.
 */
function replyAllDraft(parent: Email): ComposeDraft {
	const recipients = replyAllRecipients(parent, ownAddressForReply());
	return {
		...replyDraft(parent),
		to: recipients.to.join(', '),
		cc: recipients.cc.join(', ')
	};
}

/**
 * The pre-filled draft for a forward of `parent` (US-H04).
 *
 * **To is empty, and that is the story.** A forward's whole premise is that the
 * recipient is someone new; pre-filling anybody — the original sender, the
 * original recipients — is one un-noticed Send away from mailing a private
 * message back to the person it came from.
 */
function forwardDraft(parent: Email): ComposeDraft {
	return {
		to: '',
		cc: '',
		bcc: '',
		subject: forwardSubject(parent.subject),
		body: forwardBody({
			sender: senderLabel(parent.fromName, parent.fromEmail),
			timestamp: absoluteTime(parent.receivedAt),
			subject: parent.subject.trim(),
			to: addressListLabel(parent.toEmails),
			// The same plain-text rendering the thread view shows, for the reason the
			// reply draft uses it: a plain-text send has nowhere to put markup.
			body: bodyPlainText(parent.bodyText, parent.bodyHtml)
		})
	};
}

function prefill(mode: ComposeMode, parent: Email): ComposeDraft {
	if (mode === 'reply') return replyDraft(parent);
	if (mode === 'replyAll') return replyAllDraft(parent);
	return forwardDraft(parent);
}

export const load: PageServerLoad = async ({ url }) => {
	const { draftId, saved, source } = await resolveCompose(url);
	const parent = await loadParent(source?.emailId ?? null);
	// The files this forward will carry, for display only. The *send* re-reads
	// them from the parent row (`loadForwardedAttachments`) — nothing here is
	// trusted on the way back in.
	const attachments =
		parent && source?.mode === 'forward' ? await getAttachmentsByEmailId(db, parent.id) : [];

	return {
		contacts: await listContactsForSuggestions(db),
		// Minted here when the URL has none, so the page knows its draft's id before
		// the first autosave and every save is an idempotent upsert (US-M03).
		draftId: draftId ?? crypto.randomUUID(),
		// What was saved, when resuming. The page seeds from it in preference to
		// the reply/forward pre-fill: the owner's edits outrank the template.
		savedDraft: saved
			? {
					draft: {
						to: saved.toText,
						cc: saved.ccText,
						bcc: saved.bccText,
						subject: saved.subject,
						body: saved.body
					} satisfies ComposeDraft,
					attachments: saved.attachments,
					updatedAt: saved.updatedAt
				}
			: null,
		// Null on the ordinary compose screen. When present the page seeds its
		// fields from it and carries the id back on submit.
		// `threadId` is here for the page's back-link only; the *send* re-reads what
		// it needs from the row rather than trusting a round trip.
		context:
			parent && source
				? {
						mode: source.mode,
						emailId: parent.id,
						threadId: parent.threadId,
						draft: prefill(source.mode, parent),
						// `id` is the list's key: two attachments on one message can share
						// a filename (see `inbound/attachments.ts`), so keying the rendered
						// list by name or size would collide.
						attachments: attachments.map((attachment) => ({
							id: attachment.id,
							filename: attachment.filename,
							size: formatFileSize(attachment.sizeBytes),
							// The raw number too, not just the rendered one: these bytes
							// count against the same per-message limit the picker enforces
							// (US-H05), so the picker has to be able to add them up.
							sizeBytes: attachment.sizeBytes
						}))
					}
				: null
	};
};

/**
 * Where the owner lands after leaving compose by sending or discarding: the
 * thread a reply belongs to, or the inbox.
 */
function landingPath(threadId: string | null): string {
	return threadId ? resolve('/(app)/inbox/[threadId]', { threadId }) : resolve('/(app)/inbox');
}

/** Reads one compose field out of a submitted form, tolerating its absence. */
function field(form: FormData, name: keyof ComposeDraft | 'attachments'): string {
	const value = form.get(name);
	return typeof value === 'string' ? value : '';
}

export const actions = {
	/**
	 * Re-checks the compose form server-side, sends it, and records what was sent
	 * (US-H02).
	 *
	 * Three steps in a fixed order, and the order is the whole design:
	 *
	 * 1. **Validate** with the same `validateComposeDraft` the button is gated on,
	 *    so the rule is enforced even without JavaScript.
	 * 2. **Send.** The only step whose failure means nothing happened, and
	 *    therefore the only one that offers a retry.
	 * 3. **Store.** Runs *after* delivery on purpose: the alternative (write the
	 *    row, then send) has to either roll back a committed row or leave an
	 *    `emails` row for mail that never went out, and a phantom sent message is
	 *    the worse of the two lies. The cost is the reverse gap — delivered but
	 *    unrecorded — which is why that case still redirects as sent, with a
	 *    `warning` in the "Sent" notice instead of an error (US-M03).
	 *
	 * Every failure path returns the draft back to the page (FR-4: "send failures must
	 * never silently drop composed content"), which is what makes the retry above
	 * a real one — the page renders from `form?.draft`, so a failed send
	 * re-renders exactly what was typed.
	 *
	 * One honest limit on that: the **401** path's draft only reaches a caller that
	 * skips the loads (an `x-sveltekit-action` fetch). For an ordinary form POST,
	 * SvelteKit runs the page's `load` chain after the action, and
	 * `(app)/+layout.server.ts` redirects a session-less request to `/login` — that
	 * redirect wins and the returned draft is dropped. Preserving a draft across an
	 * expired session needs client-side storage, which is not this story; what
	 * matters here is that the refusal happens *before* anything is sent.
	 *
	 * **The session is validated here, in the action — before anything is sent.**
	 * `(app)/+layout.server.ts` protects page renders, and SvelteKit runs an action
	 * *before* any `load`, so without this check a POST would run its whole body —
	 * now a real send on the owner's domain — before the layout ever redirected an
	 * anonymous caller. See `docs/notes/auth.md` and CLAUDE.md.
	 */
	send: async ({ cookies, request, url }) => {
		// The body is read before the session is checked so that *every* return
		// path can echo the draft back — reading a form body is not a mutation, so
		// nothing has happened yet if the session then turns out to be invalid.
		const form = await request.formData();
		const draft: ComposeDraft = {
			to: field(form, 'to'),
			cc: field(form, 'cc'),
			bcc: field(form, 'bcc'),
			subject: field(form, 'subject'),
			body: field(form, 'body')
		};
		// The files the browser uploaded to R2 before this submit (US-H05). Only the
		// keys and names survive the parse; the sizes and content types come from R2
		// itself below, so nothing the form claims about them can widen the limit.
		// Echoed on every return path, exactly like the draft.
		const pending = parsePendingAttachments(field(form, 'attachments'));

		const session = await validateSession(db, cookies);
		if (!session)
			return fail(401, {
				draft,
				attachments: pending,
				error: 'Not authenticated.'
			} satisfies ComposeResult);

		// The reply target comes from the *same* place the load read it — the query
		// string, which the page's form action carries across the POST (see the
		// `replyAction` comment in `+page.svelte`) — so the screen that was rendered
		// and the send that follows it can never disagree about what is being
		// replied to. Only the id travels; everything else is re-read from the row
		// (`loadReplyTarget`).
		//
		// A reply whose parent has since been deleted degrades to a new thread
		// rather than failing the send: the message the owner wrote is still worth
		// delivering, and inbound's subject fallback usually re-joins it anyway.
		const { draftId, source } = await resolveCompose(url);
		const parent = await loadParent(source?.emailId ?? null);
		const forwarding = parent !== null && source?.mode === 'forward';

		const validation = validateComposeDraft(draft);
		if (!validation.valid) {
			return fail(400, {
				draft,
				attachments: pending,
				errors: validation.errors
			} satisfies ComposeResult);
		}

		// Every file this message will carry is read into memory *before* the send,
		// and a failure to read any of them refuses it — the opposite of how
		// attachments are treated everywhere else in this app, and true of both
		// sources. Mail cannot be un-sent: a message whose attachment quietly went
		// missing is one that says "see attached" and doesn't, and the owner has no
		// way to know. Failing now costs a retry with the draft, and the uploads,
		// still on screen (FR-4).
		//
		// Picked files first, so their real sizes (from R2, not from the form) are
		// known when the forwarded set is checked against the same *per-message*
		// limit: the ceiling is a property of the message, not of either source.
		let pickedAttachments: OutboundAttachment[];
		let forwardedAttachments: OutboundAttachment[] = [];
		try {
			pickedAttachments = await loadPendingAttachments(pending, {
				head: headR2Object,
				download: downloadFromR2
			});
			if (forwarding) {
				forwardedAttachments = await loadForwardedAttachments(
					db,
					parent.id,
					{ download: downloadFromR2 },
					loadedTotalBytes(pickedAttachments)
				);
			}
		} catch (error) {
			console.error('send could not read its attachments:', parent?.id ?? null, error);
			const tooLarge = error instanceof AttachmentsTooLargeError;
			return fail(tooLarge ? 400 : 502, {
				draft,
				attachments: pending,
				error: tooLarge
					? `These attachments are too large to send (limit ${formatFileSize(MAX_ATTACHMENT_TOTAL_BYTES)}).`
					: 'Could not read this message’s attachments. Nothing was sent — try again.'
			} satisfies ComposeResult);
		}

		// Forwarded first, then the owner's own files, so a forward's recipient sees
		// the original message's attachments in their original order with the new
		// ones appended.
		const outboundAttachments = [...forwardedAttachments, ...pickedAttachments];

		// The recipients `validateComposeDraft` already parsed, not a second parse of
		// the raw fields: two parses are two rules waiting to disagree, and `cc` here
		// has had any address that is also in `to` removed.
		// INBOX_EMAIL is configuration, read at first use: missing or malformed, it
		// throws, and that must come back as a `fail` with the draft like any other
		// refused send, never a thrown 500 that loses what the owner wrote.
		let from: string;
		try {
			from = getOutboundSender();
		} catch (error) {
			console.error('compose send has no sender address:', error);
			return fail(500, {
				draft,
				attachments: pending,
				error: 'This inbox has no sending address configured (INBOX_EMAIL). Nothing was sent.'
			} satisfies ComposeResult);
		}
		const messageId = newOutboundMessageId(from);
		// Resend requires a subject, and the draft rule deliberately allows an empty
		// one when there is a body. A visible placeholder is better than either
		// refusing the send or letting the provider reject it.
		const subject = draft.subject.trim() === '' ? '(no subject)' : draft.subject.trim();
		// The parent's *stored* `message_id` — the id this app knows about, which for
		// an inbound parent is the id its sender's client minted and for an outbound
		// one is the id `outbound/message-id.ts` minted. Either way it is the value a
		// receiving client will echo back, so it is the right thing to cite.
		//
		// A **forward cites nothing**. It is a new conversation with a new person
		// (US-H04's second criterion makes that explicit for the thread), and
		// `In-Reply-To` pointing at a message the recipient has never seen would ask
		// their client to file this mail under a thread it doesn't have.
		const inReplyTo = forwarding ? null : (parent?.messageId ?? null);

		try {
			await sendOutboundEmail({
				to: validation.to,
				cc: validation.cc,
				bcc: validation.bcc,
				subject,
				text: draft.body,
				messageId,
				inReplyTo,
				attachments: outboundAttachments.map((attachment) => ({
					filename: attachment.filename,
					contentType: attachment.contentType,
					content: attachment.bytes
				}))
			});
		} catch (error) {
			// The send is the only step whose failure means "nothing happened", so it
			// is the only one that returns the draft for a retry (FR-4). `fail(502)`
			// rather than a thrown 500: an unhandled error renders the error page and
			// the composed message is gone.
			console.error('compose send failed:', error);
			return fail(502, {
				draft,
				attachments: pending,
				error: 'Sending failed. Your message is still here — try again.'
			} satisfies ComposeResult);
		}

		// Past this point the mail is out. Nothing below may report failure in a way
		// that reads as "not sent", or the owner sends it twice.
		let storedThreadId: string | null = null;
		let warning: string | null = null;
		try {
			const { email } = await storeSentEmail(db, {
				messageId,
				inReplyTo,
				// The thread comes from the parent *row*, so a reply lands in the same
				// thread as the message it answers no matter what the headers do on the
				// wire (US-H03, FR-2). This is the reliable half of threading: the
				// header path is best-effort in this direction because SES rewrites
				// `Message-ID` — see `docs/notes/compose.md`. Null here starts a new
				// thread, which is what composing from scratch means — and what a
				// *forward* means too (US-H04): the recipient is new, so the
				// conversation is new. Burying it in the original thread would file a
				// message to a third party under a conversation they were never part
				// of, and the thread view would show it as a reply that never came.
				threadId: forwarding ? null : (parent?.threadId ?? null),
				fromEmail: from,
				fromName: getInboxName(),
				toEmails: validation.to,
				ccEmails: validation.cc,
				bccEmails: validation.bcc,
				subject,
				bodyText: draft.body
			});
			storedThreadId = email.threadId;

			// Deliberately outside `storeSentEmail`'s transaction and after it: this
			// is R2 work, and an upload cannot be rolled back by a database rollback.
			// Best-effort, per `storeOutboundAttachments` — the mail is already out,
			// so a failed copy costs the owner's own record of a file the recipient
			// already has, and it must not turn a delivered message into an error.
			let failedSources: string[] = [];
			if (outboundAttachments.length > 0) {
				const { failed } = await storeOutboundAttachments(db, email.id, outboundAttachments, {
					upload: (key, body, contentType) => uploadToR2(key, body, contentType),
					remove: deleteFromR2
				});
				failedSources = failed;
				if (failed.length > 0) {
					warning = 'Delivered with its attachments, but your copy of them could not be saved.';
				}
			}

			// A picked file now exists twice: under the pending key the browser
			// uploaded to, and under this message's own key (`outboundObjectKey`
			// copies rather than aliases, so one message's delete can never empty
			// another's file). The pending copy has served its purpose.
			//
			// **Except when the copy failed.** Then the pending object is the only
			// remaining copy of a file the recipient already has, so it is left in
			// place: leaking an object under the prefix that exists to hold unclaimed
			// uploads is cheap, and deleting the owner's last copy of their own
			// attachment is not. The rest is best-effort and never reported — the mail
			// is already out.
			await discardPendingAttachments(
				pending
					.map((attachment) => attachment.key)
					.filter((key) => !failedSources.includes(pendingUploadId(key))),
				deleteFromR2
			);
		} catch (error) {
			console.error('compose send stored no row:', messageId, error);
			warning = 'Delivered, but this copy could not be saved to your inbox.';
		}

		// The draft has become a sent message (US-M03), whatever happened to the
		// stored copy: the mail is out, and a draft left behind is one click from
		// sending it twice. The files the send carried were handled by the sweep above
		// (or deliberately kept); any other file the row still lists (picked in another
		// tab, or a removal whose DELETE failed) has nothing left pointing at it.
		if (draftId) {
			try {
				const removed = await deleteDraft(db, draftId);
				const sentKeys = new Set(pending.map((attachment) => attachment.key));
				await discardPendingAttachments(
					(removed?.attachments ?? [])
						.map((attachment) => attachment.key)
						.filter((key) => !sentKeys.has(key)),
					deleteFromR2
				);
			} catch (error) {
				console.error('sent, but the draft row could not be removed:', draftId, error);
			}
		}

		// A successful send leaves the compose screen (US-M03): back to the thread a
		// reply joined, or to the inbox for a new message or a forward, with a
		// one-shot "Sent" notice there. Staying here with a cleared form was a dead
		// end whose only obvious gesture was to write the same mail again.
		setComposeFlash(cookies, { kind: 'sent', threadId: storedThreadId, warning });
		redirect(303, landingPath(forwarding ? null : (parent?.threadId ?? null)));
	},

	/**
	 * Discards this screen's draft (US-M03): deletes the row and sweeps the files
	 * it was holding in `outbound/pending/`. The page asks for confirmation before
	 * it submits; this is the deliberate, irreversible half.
	 *
	 * The files swept are the saved row's **and** the submitted form's: the form
	 * may hold a file picked since the last autosave, and the row may hold one the
	 * form no longer lists. Both lists only ever contain keys under the pending
	 * prefix (`parsePendingAttachments`), so this can never reach a sent
	 * message's own copy.
	 *
	 * **Validates the session itself**, before deleting anything — see the cross-
	 * cutting rule in CLAUDE.md.
	 */
	discard: async ({ cookies, request, url }) => {
		const form = await request.formData();
		const session = await validateSession(db, cookies);
		// Echoes what was on screen, in the one result shape the page reads.
		if (!session)
			return fail(401, {
				draft: {
					to: field(form, 'to'),
					cc: field(form, 'cc'),
					bcc: field(form, 'bcc'),
					subject: field(form, 'subject'),
					body: field(form, 'body')
				},
				attachments: parsePendingAttachments(field(form, 'attachments')),
				error: 'Not authenticated.'
			} satisfies ComposeResult);

		const { draftId, source } = await resolveCompose(url);
		const keys = new Set(
			parsePendingAttachments(field(form, 'attachments')).map((attachment) => attachment.key)
		);
		if (draftId) {
			const removed = await deleteDraft(db, draftId);
			for (const attachment of removed?.attachments ?? []) keys.add(attachment.key);
		}
		await discardPendingAttachments([...keys], deleteFromR2);

		const parent = source && source.mode !== 'forward' ? await loadParent(source.emailId) : null;
		setComposeFlash(cookies, { kind: 'discarded', threadId: null, warning: null });
		redirect(303, landingPath(parent?.threadId ?? null));
	}
} satisfies Actions;
