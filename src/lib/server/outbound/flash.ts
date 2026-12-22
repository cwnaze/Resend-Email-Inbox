// The one-shot "Sent" / "Draft discarded" notice (US-M03).
//
// A successful send now redirects (303) away from the compose screen to where the
// owner was working — the thread for a reply, the inbox otherwise — so the
// confirmation has to survive one redirect and be shown on a page the compose
// route does not render. A short-lived cookie does that without putting anything
// in the landing URL (a `?sent=1` would re-toast on every reload and every shared
// link). `(app)/+layout.server.ts` takes it — reads *and* deletes — so it shows
// exactly once.
//
// Server-only: it is cookie plumbing, imported by `+page.server.ts` and the
// layout load. The value is not trusted on the way back in; `takeComposeFlash`
// re-validates its shape and the page renders it as text.
import type { Cookies } from '@sveltejs/kit';

const FLASH_COOKIE = 'compose_flash';

export type ComposeFlash = {
	/** Unique per notice, so the toast re-shows for a second send in one session. */
	id: string;
	kind: 'sent' | 'discarded';
	/** The thread the sent message landed in, when it was stored. */
	threadId: string | null;
	/** Delivered, but something after the send failed — see the compose action. */
	warning: string | null;
};

export function setComposeFlash(cookies: Cookies, flash: Omit<ComposeFlash, 'id'>): void {
	cookies.set(FLASH_COOKIE, JSON.stringify({ id: crypto.randomUUID(), ...flash }), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		// A minute is far longer than one redirect needs, and short enough that a
		// notice nobody saw (the redirect never followed) does not turn up later.
		maxAge: 60
	});
}

/** Reads the pending notice, if any, and clears it so it shows exactly once. */
export function takeComposeFlash(cookies: Cookies): ComposeFlash | null {
	const raw = cookies.get(FLASH_COOKIE);
	if (raw === undefined) return null;
	cookies.delete(FLASH_COOKIE, { path: '/' });
	try {
		const value = JSON.parse(raw) as Partial<ComposeFlash>;
		if (typeof value.id !== 'string') return null;
		if (value.kind !== 'sent' && value.kind !== 'discarded') return null;
		return {
			id: value.id,
			kind: value.kind,
			threadId: typeof value.threadId === 'string' ? value.threadId : null,
			warning: typeof value.warning === 'string' ? value.warning : null
		};
	} catch {
		return null;
	}
}
