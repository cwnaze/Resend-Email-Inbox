<script lang="ts">
	/**
	 * Bridges compose's one-shot notice (US-M03) to the app's one toast (US-M01).
	 *
	 * A send or discard redirects, and leaves a short-lived `compose_flash` cookie
	 * that the `(app)` shell takes (`server/outbound/flash.ts`) and passes in here.
	 * This renders nothing itself: it shows each new notice through `toast.show`, so
	 * the app has a single notice surface and one notice replaces another rather
	 * than two stacking.
	 */
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from '$lib/components/toast.svelte';

	type Flash = {
		id: string;
		kind: 'sent' | 'discarded';
		threadId: string | null;
		warning: string | null;
	};

	let { flash }: { flash: Flash | null } = $props();

	/** A warning (delivered, but not saved) stays long enough to read properly. */
	const WARNING_MS = 20000;

	// The layout data reloads for unrelated reasons (the Drafts count) and then
	// carries `null` or the same notice again; only a new id is a new notice.
	let lastId: string | null = null;

	$effect(() => {
		if (!flash || flash.id === lastId) return;
		lastId = flash.id;

		if (flash.kind === 'discarded') {
			toast.show('Draft discarded.');
			return;
		}

		// A reply lands on its own thread; a link back to the page already open is noise.
		const threadId = flash.threadId;
		const action =
			threadId && page.url.pathname !== resolve('/(app)/inbox/[threadId]', { threadId })
				? {
						label: 'View message',
						run: () => goto(resolve('/(app)/inbox/[threadId]', { threadId }))
					}
				: undefined;

		toast.show(flash.warning ? `Sent, with a problem: ${flash.warning}` : 'Sent.', {
			action,
			tone: flash.warning ? 'danger' : 'default',
			duration: flash.warning ? WARNING_MS : undefined
		});
	});
</script>
