// The live inbox (US-M08), browser half: the poller, the state it feeds, and the
// clock the list's relative times tick on.
//
// The app is serverless (Vercel), so nothing can be pushed to the page; the
// page asks instead. `startPulse` polls `GET /api/mail/pulse` every 30s while
// the tab is visible, at once when it becomes visible or gains focus, backs off
// on errors, and stops entirely while hidden. The shell's `LiveMail.svelte`
// owns the one poller and decides what a change means for the current route.
// See `docs/notes/inbox-list.md` ("Live inbox").
import { browser } from '$app/environment';
import {
	PULSE_INTERVAL_MS,
	PULSE_MIN_GAP_MS,
	PULSE_PATH,
	pulseDelay,
	pulseSearch,
	type MailPulse
} from './pulse';

class LiveMail {
	/**
	 * The Inbox unread count as last known, from whichever came last: a page
	 * load (seeded by `LiveMail.svelte`) or a poll. Null before either.
	 */
	inboxUnread = $state<number | null>(null);

	/** The open thread's visible message count from the last poll, if one is open. */
	thread = $state<{ id: string; visible: number } | null>(null);

	/** New messages waiting behind the list's "N new messages [Show]" bar. */
	listPending = $state(0);

	/** Reasons the list must not refresh under the owner right now (see `holdList`). */
	holds = $state(0);

	/**
	 * Keeps the inbox list from refreshing in place until the returned release is
	 * called; new mail then waits behind the "N new messages [Show]" bar.
	 *
	 * For list state a refresh would lose or shift: a selection in progress, pages
	 * appended by Load more. The list also holds by itself while scrolled away from
	 * the top. Release exactly once (extra calls are ignored).
	 */
	holdList(): () => void {
		this.holds += 1;
		let released = false;
		return () => {
			if (released) return;
			released = true;
			this.holds -= 1;
		};
	}
}

export const live = new LiveMail();

/**
 * "Now", for relative times. Ticks every 30s while the tab is visible, so "4m
 * ago" turns over to "5m ago" without a reload. On the server it is always the
 * real time (module state there is shared between requests, and a server-start
 * timestamp would date every render).
 */
class Clock {
	#now = $state(new Date());

	get now(): Date {
		return browser ? this.#now : new Date();
	}

	tick(): void {
		this.#now = new Date();
	}
}

export const clock = new Clock();

export type PulseHandlers = {
	/** The thread the tab has open, if any; its count comes back in `pulse.thread`. */
	threadId: () => string | null;
	/** Every successful poll. `changed` is false for the first (the baseline). */
	onPulse: (pulse: MailPulse, changed: boolean) => void;
};

/**
 * Starts the one poller. Returns a stop function that clears every timer and
 * listener and aborts a poll in flight, so nothing outlives the shell.
 */
export function startPulse(handlers: PulseHandlers): () => void {
	let marker: string | null = null;
	let since: number | null = null;
	let failures = 0;
	let lastStart = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let clockTimer: ReturnType<typeof setInterval> | undefined;
	let inflight: AbortController | null = null;
	let stopped = false;

	const visible = () => document.visibilityState === 'visible';

	function schedule(delay: number) {
		clearTimeout(timer);
		if (stopped || !visible()) return;
		timer = setTimeout(() => void poll(), delay);
	}

	async function poll() {
		if (stopped || !visible() || inflight) return;
		lastStart = Date.now();
		const controller = new AbortController();
		inflight = controller;
		const giveUp = setTimeout(() => controller.abort(), 10_000);
		try {
			const response = await fetch(`${PULSE_PATH}${pulseSearch(since, handlers.threadId())}`, {
				signal: controller.signal,
				headers: { accept: 'application/json' },
				cache: 'no-store'
			});
			if (response.status === 401) {
				// The session is gone. Polling can't fix that; the next navigation
				// lands on the login page.
				stopped = true;
				return;
			}
			if (!response.ok) throw new Error(`pulse ${response.status}`);
			const pulse = (await response.json()) as MailPulse;
			failures = 0;
			const changed = marker !== null && pulse.marker !== marker;
			marker = pulse.marker;
			since = pulse.cursor;
			if (!stopped) handlers.onPulse(pulse, changed);
		} catch {
			// Aborted because the tab was hidden is not a failure; a timeout is.
			if (stopped || (controller.signal.aborted && !visible())) return;
			failures += 1;
		} finally {
			clearTimeout(giveUp);
			if (inflight === controller) inflight = null;
			schedule(pulseDelay(failures));
		}
	}

	/** Visible again or focused: poll now (unless one just ran) and tick the clock. */
	function wake() {
		if (stopped || !visible()) return;
		clock.tick();
		startClock();
		if (Date.now() - lastStart < PULSE_MIN_GAP_MS) {
			schedule(pulseDelay(failures));
			return;
		}
		// A focus right after a failure doesn't wait out the backoff: the owner is
		// looking now, and one extra request is cheap.
		void poll();
	}

	function startClock() {
		clearInterval(clockTimer);
		clockTimer = setInterval(() => clock.tick(), PULSE_INTERVAL_MS);
	}

	function onVisibility() {
		if (visible()) {
			wake();
		} else {
			// Hidden: nothing runs. No timers, and no poll left in flight.
			clearTimeout(timer);
			clearInterval(clockTimer);
			inflight?.abort();
		}
	}

	document.addEventListener('visibilitychange', onVisibility);
	window.addEventListener('focus', wake);
	if (visible()) startClock();
	void poll();

	return () => {
		stopped = true;
		clearTimeout(timer);
		clearInterval(clockTimer);
		inflight?.abort();
		document.removeEventListener('visibilitychange', onVisibility);
		window.removeEventListener('focus', wake);
	};
}
