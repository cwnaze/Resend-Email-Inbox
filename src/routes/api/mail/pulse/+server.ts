// GET /api/mail/pulse (US-M08): the live inbox's change probe.
//
// Polled every ~30s by every visible tab (`lib/inbox/live.svelte.ts`), so it has
// to stay cheap: the session check, then one small statement (`mailPulse`). The
// app is serverless on Vercel, so there is no socket or stream to push over;
// a poll that answers in one round trip is the whole design.
//
// **It validates the session itself.** It is outside `(app)/`, and a layout
// load never runs for a `+server.ts` anyway (CLAUDE.md). 401 with no body when
// there is no session: the poller stops on a 401 rather than backing off.
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { validateSession } from '$lib/server/auth/session';
import { mailPulse } from '$lib/server/db/pulse';
import { parsePulseSince, parsePulseThread } from '$lib/inbox/pulse';

export const GET: RequestHandler = async ({ cookies, url }) => {
	const session = await validateSession(db, cookies);
	if (!session) error(401, 'Not authenticated');

	const pulse = await mailPulse(db, {
		since: parsePulseSince(url.searchParams.get('since')),
		threadId: parsePulseThread(url.searchParams.get('thread'))
	});

	// Never cached: by a browser, a proxy or Vercel's edge. Private mail metadata.
	return json(pulse, { headers: { 'cache-control': 'private, no-store' } });
};
