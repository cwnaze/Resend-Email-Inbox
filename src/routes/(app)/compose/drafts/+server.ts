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

export const PUT: RequestHandler = async ({ request, cookies }) => {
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
	// blank row in the Drafts list. It holds no files (blank means none), so there
	// is nothing in R2 to sweep.
	if (isDraftBlank(draft)) {
		const removed = await deleteDraft(db, draft.id);
		return json({ saved: false, removed: removed !== undefined });
	}

	const { draft: row, created } = await saveDraft(db, draft);
	return json({ saved: true, created, updatedAt: row.updatedAt.toISOString() });
};
