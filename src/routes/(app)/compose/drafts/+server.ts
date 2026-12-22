// Compose autosave (US-M03): `PUT /compose/drafts` with the draft as JSON.
//
// An endpoint rather than a form action because the page calls it from script —
// debounced while typing, and with `keepalive` as the page is left — and wants a
// small JSON answer back, not a re-render.
//
// **Validates the session itself.** `(app)/+layout.server.ts` never runs for a
// `+server.ts` request, so without this check the route group's one choke point
// would not cover it (CLAUDE.md's cross-cutting rule; `compose/uploads` is the
// sibling example).
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { validateSession } from '$lib/server/auth/session';
import { isDraftBlank, parseDraftPayload } from '$lib/compose/drafts';
import { deleteDraft, saveDraft } from '$lib/server/db/drafts';
import { discardPendingAttachments } from '$lib/server/outbound/uploads';
import { deleteFromR2 } from '$lib/server/r2';

export const PUT: RequestHandler = async ({ request, cookies, url }) => {
	const session = await validateSession(db, cookies);
	if (!session) error(401, 'Not authenticated.');

	let raw: unknown;
	try {
		raw = await request.json();
	} catch {
		error(400, 'Expected a JSON draft.');
	}
	const draft = parseDraftPayload(raw);
	if (!draft) error(400, 'Not a valid draft.');

	// Emptying every field is how a draft is emptied: delete rather than keep a
	// blank row in the Drafts list. The payload lists no files, but the row may still
	// (an attachment whose DELETE failed, or one removed in another tab), and nothing
	// would point at those pending objects once the row is gone, so sweep them.
	if (isDraftBlank(draft)) {
		const removed = await deleteDraft(db, draft.id);
		await discardPendingAttachments(
			(removed?.attachments ?? []).map((attachment) => attachment.key),
			deleteFromR2
		);
		return json({ saved: false, removed: removed !== undefined });
	}

	// `?existing=1`: the page saved this draft before, so it may only update it (see saveDraft).
	const existingOnly = url.searchParams.get('existing') === '1';
	const { draft: row, created } = await saveDraft(db, draft, new Date(), existingOnly);
	if (!row) return json({ saved: false, gone: true });
	return json({ saved: true, created, updatedAt: row.updatedAt.toISOString() });
};
