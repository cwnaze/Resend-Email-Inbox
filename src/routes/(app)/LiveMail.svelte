<script lang="ts">
	/**
	 * The live inbox (US-M08). Mounted once by the `(app)` shell; renders nothing.
	 *
	 * Runs the one poller (`startPulse`) and decides what a change means for the route the owner is
	 * on:
	 * - **Inbox list:** refresh in place (`invalidateAll`: rows are keyed, so scroll, focus and row
	 *   state survive) when the list is at the top and nobody holds it; otherwise count the arrivals
	 *   into `live.listPending` for the list's "N new messages [Show]" bar. No toast in the Inbox,
	 *   where the row (or the bar) already says it.
	 * - **Thread view:** never refreshed under the reader (its load marks the thread read). The open
	 *   thread's count goes to `live.thread` for the "new message in this conversation" notice;
	 *   mail for another thread gets the toast.
	 * - **Anywhere else:** the toast, "New mail from Ana Ruiz [Open]", at most one per poll, and never
	 *   over a toast that carries its own action (an Undo is worth more than a notice).
	 *
	 * It also keeps the tab title ("(3) Inbox") and the favicon badge on the Inbox unread count.
	 */
	import { untrack } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from '$lib/components/toast.svelte';
	import { live, startPulse } from '$lib/inbox/live.svelte';
	import { newMailMessage, titleWithUnread, type MailPulse } from '$lib/inbox/pulse';
	import { resetFaviconBadge, setFaviconBadge } from '$lib/inbox/favicon-badge';

	type MailboxCounts = { inboxUnread: number } | undefined;

	/** The list may refresh under the owner only near the top, where new rows can't shove what they read. */
	const LIST_TOP_SLACK_PX = 64;

	const openThreadId = $derived(
		page.route.id === '/(app)/inbox/[threadId]' ? (page.params.threadId ?? null) : null
	);

	// Every page load carries a fresh count (the thread page's own recount wins over the layout's),
	// so a new `page.data` resets what the last poll said, and anything it was waiting on.
	$effect(() => {
		const counts = page.data.mailboxCounts as MailboxCounts;
		untrack(() => {
			if (counts) live.inboxUnread = counts.inboxUnread;
			live.thread = null;
			live.listPending = 0;
		});
	});

	function listCanRefresh(): boolean {
		const root = document.querySelector<HTMLElement>('[data-scroll-root]');
		return live.holds === 0 && (root?.scrollTop ?? 0) <= LIST_TOP_SLACK_PX;
	}

	async function onPulse(pulse: MailPulse, changed: boolean) {
		live.inboxUnread = pulse.inboxUnread;
		live.thread = pulse.thread && pulse.thread.id === openThreadId ? pulse.thread : null;
		if (!changed) return;

		const route = page.route.id;
		const mailbox = page.data.mailbox as string | undefined;
		let covered = false;

		if (route === '/(app)/inbox') {
			// Only the unsearched Inbox shows every arrival; in Starred or Archive, under a search or
			// the Read filter, the row isn't there to see.
			covered = mailbox === 'inbox' && !page.data.query && page.data.filter !== 'read';
			if (listCanRefresh()) {
				await invalidateAll();
			} else {
				live.listPending += pulse.newCount;
			}
		} else if (route === '/(app)/inbox/[threadId]') {
			covered = pulse.latest?.threadId === openThreadId;
		}

		const latest = pulse.latest;
		if (pulse.newCount > 0 && latest && !covered && !toast.current?.action) {
			const href = resolve('/(app)/inbox/[threadId]', { threadId: latest.threadId });
			toast.show(newMailMessage(pulse.newCount, latest.sender), {
				action: { label: 'Open', run: () => goto(href) }
			});
		}
	}

	// Untracked: the first poll reads `openThreadId`, and moving between threads must not restart
	// the poller (that would reset its baseline and swallow the next change).
	$effect(() =>
		untrack(() =>
			startPulse({
				threadId: () => openThreadId,
				onPulse: (pulse, changed) => void onPulse(pulse, changed)
			})
		)
	);

	// "(3) Inbox": the count goes in front of whatever title the page set, and is put back whenever
	// a page changes its title. Pages without one read as "Inbox".
	const unread = $derived(live.inboxUnread ?? 0);

	function applyTitle(count: number) {
		const wanted = titleWithUnread(document.title || 'Inbox', count);
		if (document.title !== wanted) document.title = wanted;
	}

	$effect(() => {
		const count = unread;
		applyTitle(count);
		void setFaviconBadge(count);
		const observer = new MutationObserver(() => applyTitle(count));
		observer.observe(document.head, { childList: true, subtree: true, characterData: true });
		return () => observer.disconnect();
	});

	$effect(() => () => {
		document.title = titleWithUnread(document.title, 0);
		resetFaviconBadge();
	});
</script>
