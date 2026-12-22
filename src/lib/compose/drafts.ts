// Compose drafts (US-M03): the pure half — the shape a draft travels in, and the
// parse that refuses anything else.
//
// Pure like `addresses.ts` (no env, no db, no DOM), for the same reason: the
// compose page decides when there is something worth saving with `isDraftBlank`,
// the autosave endpoint decides the same thing on the way in, and the verify
// script asserts both without a browser. Relative imports only — bare `tsx` has
// no `$lib` alias.
import { parsePendingAttachments, type PendingAttachment } from './attachments';

/**
 * How a draft's compose screen was opened. `replyAll` is Reply with the other
 * recipients copied; past the pre-fill it threads exactly like `reply`.
 */
export type DraftMode = 'reply' | 'replyAll' | 'forward';

export const DRAFT_MODES: readonly DraftMode[] = ['reply', 'replyAll', 'forward'];

/** What the compose page sends on every autosave, and what a draft row holds. */
export type DraftPayload = {
	/**
	 * Minted by the compose `load`, not by the save. Knowing the id before the
	 * first save is what makes the save an idempotent upsert: two saves racing
	 * before the first one answers write one row, not two.
	 */
	id: string;
	to: string;
	cc: string;
	bcc: string;
	subject: string;
	body: string;
	mode: DraftMode | null;
	/** The message a reply/forward draft answers. Null for a new message. */
	sourceEmailId: string | null;
	attachments: PendingAttachment[];
};

/**
 * Field caps. Generous — a draft is the owner's own text — but finite, because
 * the endpoint takes a JSON body and a runaway client should not be able to
 * write megabytes per keystroke. The body cap is far above any real email.
 */
export const MAX_DRAFT_BODY_LENGTH = 500_000;
export const MAX_DRAFT_FIELD_LENGTH = 10_000;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** True for a draft id this app could have minted (`crypto.randomUUID()`). */
export function isDraftId(value: unknown): value is string {
	return typeof value === 'string' && UUID_PATTERN.test(value);
}

/**
 * True when there is nothing in the draft worth keeping: every text field is
 * whitespace and no file is attached. The page does not save a blank draft, and
 * the endpoint deletes one instead of storing it — clearing every field is how
 * the owner empties a draft, and an empty row in the Drafts list is noise.
 */
export function isDraftBlank(
	draft: Pick<DraftPayload, 'to' | 'cc' | 'bcc' | 'subject' | 'body'> & {
		attachments: readonly unknown[];
	}
): boolean {
	return (
		draft.to.trim() === '' &&
		draft.cc.trim() === '' &&
		draft.bcc.trim() === '' &&
		draft.subject.trim() === '' &&
		draft.body.trim() === '' &&
		draft.attachments.length === 0
	);
}

function text(value: unknown, max: number): string | null {
	if (value === undefined || value === null) return '';
	if (typeof value !== 'string' || value.length > max) return null;
	return value;
}

/**
 * Reads an autosave request body. Null for anything malformed — a bad id, a
 * field of the wrong type or over its cap, an unknown mode — rather than a
 * best-effort partial save: silently truncating the owner's text would be data
 * loss that looks like success.
 *
 * Attachments go through `parsePendingAttachments`, the same parse the send
 * action uses, so a draft can only ever remember keys this app minted under
 * `outbound/pending/` — resuming a draft cannot be a way to name someone else's
 * object.
 */
export function parseDraftPayload(raw: unknown): DraftPayload | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const input = raw as Record<string, unknown>;
	if (!isDraftId(input.id)) return null;

	const to = text(input.to, MAX_DRAFT_FIELD_LENGTH);
	const cc = text(input.cc, MAX_DRAFT_FIELD_LENGTH);
	const bcc = text(input.bcc, MAX_DRAFT_FIELD_LENGTH);
	const subject = text(input.subject, MAX_DRAFT_FIELD_LENGTH);
	const body = text(input.body, MAX_DRAFT_BODY_LENGTH);
	if (to === null || cc === null || bcc === null || subject === null || body === null) return null;

	const mode = input.mode ?? null;
	if (mode !== null && !DRAFT_MODES.includes(mode as DraftMode)) return null;
	const sourceEmailId = input.sourceEmailId ?? null;
	if (sourceEmailId !== null && !isDraftId(sourceEmailId)) return null;
	// A mode without a source (or the reverse) is half a context; treat it as none.
	const hasContext = mode !== null && sourceEmailId !== null;

	return {
		id: input.id,
		to,
		cc,
		bcc,
		subject,
		body,
		mode: hasContext ? (mode as DraftMode) : null,
		sourceEmailId: hasContext ? (sourceEmailId as string) : null,
		attachments: Array.isArray(input.attachments)
			? parsePendingAttachments(JSON.stringify(input.attachments))
			: []
	};
}

/** The Drafts list's recipient line: To first, else Cc/Bcc, else a placeholder. */
export function draftRecipientsLabel(draft: { to: string; cc: string; bcc: string }): string {
	const first = [draft.to, draft.cc, draft.bcc]
		.map((value) =>
			value
				.replace(/\s+/g, ' ')
				.trim()
				.replace(/^[,;\s]+|[,;\s]+$/g, '')
		)
		.find((value) => value !== '');
	return first ?? '(no recipients)';
}
