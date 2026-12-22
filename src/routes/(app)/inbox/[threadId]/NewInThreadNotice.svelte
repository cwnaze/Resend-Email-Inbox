<script lang="ts">
	/**
	 * "> 1 new message in this conversation [Show]" (US-M08).
	 *
	 * The thread view is never refreshed under the reader: its load marks the thread read, and a
	 * message appearing mid-read would be marked read unseen. So when a poll finds more visible
	 * messages in the open thread than are on screen (`live.thread`, set by `LiveMail.svelte`), this
	 * offers them instead. Show reloads the thread (which marks the new message read, because now it
	 * has been shown), scrolls to the newest message and focuses it. Sticky at the top of the pane.
	 * The status region is `position: fixed` so, out of flow, it neither takes a flex gap nor
	 * stretches the scroll container (`docs/notes/ui.md`, the sr-only rule).
	 */
	import { tick } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { live } from '$lib/inbox/live.svelte';
	import { newMessagesLabel } from '$lib/inbox/pulse';

	let { threadId, shown }: { threadId: string; shown: number } = $props();

	let busy = $state(false);
	let anchor = $state<HTMLElement | null>(null);

	const pending = $derived(
		live.thread && live.thread.id === threadId ? Math.max(0, live.thread.visible - shown) : 0
	);

	async function show() {
		if (busy) return;
		busy = true;
		const section = anchor?.parentElement;
		try {
			await invalidateAll();
			await tick();
			const newest = section?.querySelector<HTMLElement>('article:last-of-type');
			if (newest) {
				const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
				newest.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
				newest.tabIndex = -1;
				newest.focus({ preventScroll: true });
			}
		} finally {
			busy = false;
		}
	}
</script>

<div bind:this={anchor} role="status" class="sr-only" style="position: fixed">
	{pending > 0 ? `${newMessagesLabel(pending)} in this conversation.` : ''}
</div>

{#if pending > 0}
	<div
		class="sticky top-2 z-10 -my-3 flex items-center gap-3 border border-border bg-raised px-4 py-2 text-xs sm:px-6"
	>
		<span aria-hidden="true" class="text-accent-secondary">&gt;</span>
		<span class="min-w-0 flex-1 text-text-primary"
			><span class="font-semibold text-accent">{newMessagesLabel(pending)}</span> in this conversation</span
		>
		<button
			type="button"
			onclick={show}
			disabled={busy}
			class="show shrink-0 px-1 py-0.5 text-text-primary disabled:text-text-muted"
		>
			<span aria-hidden="true">[</span>{busy ? 'Loading' : 'Show'}<span aria-hidden="true">]</span
			><span class="sr-only"> new messages</span>
		</button>
	</div>
{/if}

<style>
	.show span {
		color: var(--color-accent-secondary);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.show {
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.show:not(:disabled):hover,
	.show:not(:disabled):hover span {
		color: var(--color-accent);
	}
</style>
