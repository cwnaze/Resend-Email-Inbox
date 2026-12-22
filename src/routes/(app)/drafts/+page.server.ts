// The Drafts list (US-M03): every autosaved draft, most recently edited first,
// each one a link back into compose (`/compose?draft=<id>`) and a discard.
//
// The render is protected by `(app)/+layout.server.ts`; the `discard` action
// checks the session itself, because SvelteKit runs an action *before* any
// layout load (CLAUDE.md's cross-cutting rule).
import { fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import type { Actions, PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { validateSession } from '$lib/server/auth/session';
import { deleteDraft, listDrafts } from '$lib/server/db/drafts';
import { discardPendingAttachments } from '$lib/server/outbound/uploads';
import { deleteFromR2 } from '$lib/server/r2';
import { draftRecipientsLabel, isDraftId } from '$lib/compose/drafts';
import { bodySnippet } from '$lib/inbox/format';

export const load: PageServerLoad = async ({ url }) => {
	const rows = await listDrafts(db);
	const discard = url.searchParams.get('discard');
	return {
		drafts: rows.map((draft) => ({
			id: draft.id,
			recipients: draftRecipientsLabel({ to: draft.toText, cc: draft.ccText, bcc: draft.bccText }),
			subject: draft.subject.trim(),
			// The owner's own words first: a reply's quoted original sits under two
			// blank lines, so the snippet starts with what was typed above it — and a
			// draft that is only the quote previews the quote, which is still true.
			snippet: bodySnippet(draft.body, null),
			mode: draft.mode,
			attachmentCount: draft.attachments.length,
			updatedAt: draft.updatedAt
		})),
		// The row asking "discard this?" is URL state (`?discard=<id>`), like
		// contacts' `?edit=<id>`, so the confirmation works with no JavaScript and a
		// stray click on Discard deletes nothing.
		confirmingId: isDraftId(discard) ? discard : null
	};
};

export const actions = {
	/**
	 * Deletes one draft and sweeps the files it was holding under
	 * `outbound/pending/` (best-effort, as everywhere that prefix is swept).
	 * Validates the session before deleting anything.
	 */
	discard: async ({ cookies, request }) => {
		const form = await request.formData();
		const session = await validateSession(db, cookies);
		if (!session) return fail(401, { error: 'Not authenticated.' });

		const id = form.get('id');
		if (!isDraftId(id)) return fail(400, { error: 'Not a draft.' });

		const removed = await deleteDraft(db, id);
		if (removed) {
			await discardPendingAttachments(
				removed.attachments.map((attachment) => attachment.key),
				deleteFromR2
			);
		}
		// Back to the plain list: the action's `?/discard` query would otherwise be
		// the page's URL, and a reload would re-POST.
		redirect(303, resolve('/(app)/drafts'));
	}
} satisfies Actions;
