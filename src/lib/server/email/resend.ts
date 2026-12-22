// Thin Resend client wrapper (server-only).
//
// Exports what's needed today: sending the auth-code email (US-B02), fetching a
// received email's full content and attachments (US-E02/US-E05), and sending a
// composed outbound email (US-H02). Every one of them goes through the single
// lazily-built `getClient()` rather than constructing its own.
//
// Both env reads are lazy (first send, not module import) on purpose:
// `npm run build` imports every `+server.ts` to detect its exported HTTP
// methods, so an import-time `requireEnv` would make the build itself — and
// therefore CI and any fresh clone — require real or placeholder secrets.
// Deferring to the first send loses nothing: an unset key still throws, at the
// only moment it actually matters.
import { Resend } from 'resend';
import type { GetReceivingEmailResponseSuccess } from 'resend';
import { env } from '$env/dynamic/private';
import {
	getAuthSender,
	getInboxEmail,
	getInboxName,
	getNoReplySender,
	withDisplayName
} from '$lib/server/mail-identity';

function requireEnv(name: 'RESEND_API_KEY' | 'AUTH_RECIPIENT_EMAIL'): string {
	const value = env[name];
	if (!value) {
		throw new Error(`${name} is not set`);
	}
	return value;
}

let client: Resend | undefined;

function getClient(): Resend {
	return (client ??= new Resend(requireEnv('RESEND_API_KEY')));
}

/**
 * The sole recipient of auth-code emails. This is a server-side constant —
 * never read from request input — so there is no way for a request to
 * redirect the code to an attacker-controlled address (FR-1, tasks/prd-auth.md).
 */
export function getAuthRecipient(): string {
	return requireEnv('AUTH_RECIPIENT_EMAIL');
}

/**
 * Sends the 6-digit login code to the constant AUTH_RECIPIENT_EMAIL via Resend.
 *
 * On failure the provider's message is logged server-side and a generic `Error`
 * is thrown, so nothing Resend says can be echoed back to the client by an
 * unhandled-error page.
 */
export async function sendAuthCodeEmail(code: string) {
	const { error } = await getClient().emails.send({
		from: getAuthSender(),
		to: getAuthRecipient(),
		subject: 'Your login code',
		text: `Your login code is ${code}. It expires in 10 minutes.`,
		html: `<p>Your login code is <strong style="font-family: monospace; font-size: 1.25em;">${code}</strong>.</p><p>It expires in 10 minutes.</p>`
	});
	if (error) {
		console.error('Resend auth-code send failed:', error);
		throw new Error('Failed to send auth code email');
	}
}

/**
/**
 * Acknowledges a contact-form submission to the person who sent it.
 *
 * **The submitter's message is deliberately not quoted back.** The recipient
 * here is an address typed into a public form by an unauthenticated stranger, so
 * anything this email contains is something anyone can cause to be sent, from
 * this domain, to any address they choose. Echoing the message body would turn
 * the contact form into a way to send arbitrary text to arbitrary people over
 * the mail domain's reputation. The body is therefore fixed; only the greeting
 * varies, and the name behind it is length-capped and stripped of control
 * characters by `validateSubmission`.
 *
 * It is sent from `no-reply@<domain>` (`getNoReplySender()`) rather than the
 * inbox address: this is an automated acknowledgement, and a submitter who hits
 * reply should be told to write to a monitored address instead of having their
 * follow-up arrive looking like a reply to a robot.
 *
 * `replyTo` still points at the monitored address (`INBOX_EMAIL`) — a submitter who ignores the
 * "don't reply here" line should land somewhere real rather than nowhere.
 *
 * Returns nothing and throws nothing on a provider failure: the caller has
 * already stored the submission, and a failed courtesy email must never turn a
 * successfully-received message into an error the sender sees.
 */
export async function sendContactAutoReply(to: string, name: string): Promise<void> {
	const inbox = getInboxEmail();
	const owner = getInboxName();
	const text = [
		`Hi ${name},`,
		'',
		"Thanks for reaching out — your message came through, and I'll get back to you as soon as I can.",
		'',
		`This address isn't monitored, so if you need anything else in the meantime, write to me directly at ${inbox}.`,
		...(owner ? ['', `— ${owner}`] : [])
	].join('\n');

	try {
		const { error } = await getClient().emails.send({
			from: withDisplayName(getNoReplySender()),
			to,
			replyTo: inbox,
			subject: 'Thanks for getting in touch',
			text
		});
		if (error) console.error('Resend contact auto-reply send failed:', error);
	} catch (err) {
		// A transport-level throw is the same non-event as a provider error here.
		console.error('Resend contact auto-reply threw:', err);
	}
}

/**
 * The address outbound mail is sent as (US-H02, FR-1).
 *
 * `INBOX_EMAIL` (`lib/server/mail-identity.ts`): deployment configuration, never
 * a request input. `from` is the one field of an outbound send that must never
 * be influenced by what the form submitted.
 *
 * It must be on the domain whose MX Resend holds, so a reply to something this
 * app sent comes back through the inbound webhook and lands in this inbox, rather
 * than bouncing off a subdomain nothing receives.
 */
export function getOutboundSender(): string {
	return getInboxEmail();
}

export type OutboundEmail = {
	to: string[];
	cc: string[];
	/**
	 * Blind copies (US-M03). Optional so callers that predate Bcc need not pass
	 * one. Resend puts these on the envelope only; no recipient's copy names them.
	 */
	bcc?: string[];
	subject: string;
	/** The composed message, as typed. Plain text is the only body v1 sends. */
	text: string;
	/**
	 * The `Message-ID` to put on the wire, angle brackets included, minted by
	 * `outbound/message-id.ts`. Passed in rather than generated here because the
	 * *same* string is written to `emails.message_id` — that pairing is what makes
	 * a reply thread back onto this message.
	 */
	messageId: string;
	/** The parent's `Message-ID`, for a reply (US-H03). Null for a new message. */
	inReplyTo?: string | null;
	/**
	 * Files to attach, as bytes (US-H04). Only a forward supplies any today, and
	 * they are the *original* message's files read back out of R2 — see
	 * `outbound/attachments.ts`.
	 */
	attachments?: { filename: string; contentType: string; content: Buffer }[];
};

/**
 * A send that did not happen. Carries a message safe to show the owner: the
 * provider's own wording is logged server-side only, matching every other error
 * in this module.
 */
export class OutboundSendError extends Error {
	constructor() {
		super('Failed to send email');
		this.name = 'OutboundSendError';
	}
}

/**
 * Sends one composed email (US-H02, FR-1) and returns Resend's email id.
 *
 * **Text only, no HTML part.** The compose screen is a `<textarea>`, so the
 * message *is* plain text; generating an HTML twin of it would add an escaping
 * step and a second body that can disagree with the first, in exchange for
 * nothing a recipient can see. The PRD's open question (always generate a text
 * fallback alongside HTML) is satisfied trivially in this direction — if rich
 * composition is ever added, the text part is what has to keep being generated.
 *
 * The threading headers go through `headers` because the SDK has no typed field
 * for any of them, and **which ones survive was measured, not assumed** (US-H02;
 * both probes are written up in `docs/notes/compose.md`):
 *
 * - `Message-ID` is **discarded**. Resend sends through Amazon SES, which stamps
 *   its own `<…@email.amazonses.com>` id — a send with a custom `Message-ID`
 *   arrived carrying SES's. It is still set here (it costs nothing and would
 *   start working if that ever changed) but nothing may *depend* on it: a
 *   recipient's reply will cite SES's id, which this app never learns, because
 *   `emails.get()` 404s for seconds after a send and an action cannot wait.
 * - `In-Reply-To` and `References` **are** preserved verbatim.
 *
 * That asymmetry is why `References` carries this app's own minted id even on a
 * brand-new message with no parent: a replying client copies the parent's
 * `References` into its reply, so the minted id comes back in the reply's
 * `References` chain — which `inbound/store.ts` matches against
 * `emails.message_id` (`findThreadIdByMessageIds` reads both headers). It is the
 * one header-level hook back to a message this app sent. The 30-day same-subject
 * fallback catches the rest.
 *
 * The returned id is Resend's own handle for the send — deliberately *not* what
 * `emails.message_id` stores (see `outbound/message-id.ts`); it is returned for
 * logging, where knowing which delivery a row corresponds to is worth having.
 */
export async function sendOutboundEmail(email: OutboundEmail): Promise<string> {
	// Oldest ancestor first, this message's own id last — the order `References`
	// is defined to be in, and the order `inbound/parse.ts` reverses to walk the
	// nearest ancestor first.
	const references = [email.inReplyTo, email.messageId].filter(
		(id): id is string => typeof id === 'string' && id !== ''
	);
	const headers: Record<string, string> = {
		'Message-ID': email.messageId,
		References: references.join(' ')
	};
	if (email.inReplyTo) headers['In-Reply-To'] = email.inReplyTo;

	const { data, error } = await getClient().emails.send({
		// "Casey Nazelrod <casey@…>" when INBOX_NAME is set (mail-identity.ts).
		from: withDisplayName(getOutboundSender()),
		to: email.to,
		// An empty array is omitted rather than sent: Resend rejects `cc: []` on
		// some paths, and "no Cc" is the absence of the field.
		...(email.cc.length > 0 ? { cc: email.cc } : {}),
		// Omitted when empty, for the same reason as `cc`.
		...(email.bcc && email.bcc.length > 0 ? { bcc: email.bcc } : {}),
		subject: email.subject,
		// Never the empty string: Resend answers `422 Missing \`html\` or \`text\`
		// field` for `text: ''`, and a subject-only message is a draft the compose
		// rule deliberately accepts ("a subject **or** a body"). A single space is a
		// body as far as the API is concerned and renders as the empty message it is.
		// The stored `body_text` keeps the original, so the thread view still says
		// "no body" rather than showing a phantom space.
		text: email.text === '' ? ' ' : email.text,
		// `content`, not `path`: handing Resend a presigned R2 URL to fetch would
		// make delivery depend on a link expiring on its own clock and on Resend
		// reaching a private bucket, and a failure to fetch would surface as a
		// missing file rather than a failed send. Bytes are already in hand
		// (`loadForwardedAttachments` refuses the send if they aren't), and the
		// total is capped so this stays inside a serverless function's memory.
		// Omitted rather than sent empty, matching `cc`.
		...(email.attachments && email.attachments.length > 0
			? { attachments: email.attachments }
			: {}),
		headers
	});

	if (error || !data) {
		console.error('Resend outbound send failed:', error);
		throw new OutboundSendError();
	}
	return data.id;
}

/**
 * Fetches a received (inbound) email's full content from Resend by its
 * `email_id`.
 *
 * This call is **not optional** for ingestion: the `email.received` webhook
 * payload carries metadata only — no body, no headers, no attachment content —
 * so `html`/`text`, the `From:` display name, `In-Reply-To` and the `Date:`
 * header are only available here. See `src/lib/server/inbound/parse.ts`.
 *
 * On failure the provider's message is logged server-side and a generic
 * `ReceivedEmailFetchError` is thrown, matching `sendAuthCodeEmail` — nothing
 * Resend says reaches a client through an unhandled-error page. The error
 * carries a `retryable` flag so the webhook endpoint can tell "try again later"
 * (5xx / rate limit / unknown) apart from "this will never work" (a 4xx such as
 * an `email_id` that no longer exists), which is the difference between a
 * useful Resend redelivery and an infinite retry loop.
 */
export class ReceivedEmailFetchError extends Error {
	readonly retryable: boolean;
	readonly statusCode: number | null;

	constructor(retryable: boolean, statusCode: number | null) {
		super('Failed to fetch received email');
		this.name = 'ReceivedEmailFetchError';
		this.retryable = retryable;
		this.statusCode = statusCode;
	}
}

/**
 * A 4xx other than 429 means the request itself is wrong — a missing or
 * inaccessible `email_id`, a revoked key — and repeating it verbatim cannot
 * start working. Everything else (5xx, 429, and a null status, which is what a
 * transport-level failure looks like) is worth another attempt.
 */
function isRetryableStatus(statusCode: number | null): boolean {
	if (statusCode === null) return true;
	if (statusCode === 429) return true;
	return statusCode < 400 || statusCode >= 500;
}

/**
 * Downloads one inbound attachment's bytes (US-E05).
 *
 * Two hops, both required: the Attachments API returns a short-lived signed
 * `download_url` (the content is never inlined — the same reason the webhook
 * itself is metadata-only), and the bytes are then fetched from it. The URL is
 * deliberately not returned to callers or persisted: it expires, and the app's
 * own download links are presigned from R2 on demand (see `server/r2`).
 *
 * Throws a plain `Error` rather than a retryable-flagged one: the caller
 * (`inbound/attachments.ts`) logs and omits a failed attachment instead of
 * failing the ingestion, so there is no retry decision to inform.
 */
export async function fetchReceivedAttachmentBytes(
	emailId: string,
	attachmentId: string
): Promise<{ bytes: Uint8Array; contentType: string | null }> {
	const { data, error } = await getClient().emails.receiving.attachments.get({
		emailId,
		id: attachmentId
	});
	if (error || !data) {
		console.error('Resend attachment fetch failed:', emailId, attachmentId, error);
		throw new Error('Failed to fetch inbound attachment metadata');
	}

	const response = await fetch(data.download_url);
	if (!response.ok) {
		console.error(
			'Resend attachment download failed:',
			emailId,
			attachmentId,
			`status ${response.status}`
		);
		throw new Error('Failed to download inbound attachment');
	}

	return {
		bytes: new Uint8Array(await response.arrayBuffer()),
		contentType: data.content_type ?? null
	};
}

export async function fetchReceivedEmail(
	emailId: string
): Promise<GetReceivingEmailResponseSuccess> {
	const { data, error } = await getClient().emails.receiving.get(emailId);
	if (error || !data) {
		console.error('Resend received-email fetch failed:', emailId, error);
		const statusCode = error?.statusCode ?? null;
		// A success response with no payload is a contract violation, not a
		// client error — treat it as retryable.
		throw new ReceivedEmailFetchError(error ? isRetryableStatus(statusCode) : true, statusCode);
	}
	return data;
}
