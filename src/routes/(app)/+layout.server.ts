import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { SESSION_COOKIE_NAME, clearSessionCookie, validateSession } from '$lib/server/auth/session';
import { db } from '$lib/server/db';
import { countDrafts } from '$lib/server/db/drafts';
import { takeComposeFlash } from '$lib/server/outbound/flash';

// Single choke point protecting every route under the (app) group (US-A03,
// real validation as of US-B05): hash the cookie token, look it up in
// `sessions`, reject if missing/unknown/expired. New protected pages added
// under (app)/ inherit this — never add a second parallel check.
export const load: LayoutServerLoad = async ({ cookies, depends }) => {
	// The shell's Drafts count (US-M03). Compose autosave invalidates this key when
	// a draft comes into being or goes away, so the count follows without a reload.
	depends('app:drafts');

	const session = await validateSession(db, cookies);

	if (!session) {
		// Clear the cookie on the way out so a stale/expired token isn't re-sent on
		// every subsequent request, and so the browser stops looking logged in.
		// Only when one was actually sent — a first-ever visit has no session
		// cookie, and deleting a cookie that was never there just burns a
		// Set-Cookie header on the most common unauthenticated path.
		if (cookies.get(SESSION_COOKIE_NAME)) {
			clearSessionCookie(cookies);
		}
		redirect(302, '/login');
	}

	return {
		draftCount: await countDrafts(db),
		// The one-shot notice a send or discard leaves for the page it redirects to
		// (US-M03). Taken here — read and cleared — because the shell is what every
		// landing page shares; `SentToast.svelte` renders it.
		composeFlash: takeComposeFlash(cookies)
	};
};
