<script lang="ts">
	/**
	 * "> 3 new messages [Show]" at the top of the inbox list (US-M08).
	 *
	 * Shown when mail arrived but the list could not refresh under the owner (scrolled down, or
	 * held by a selection or Load more: `live.holdList()`); `LiveMail.svelte` counts the arrivals
	 * into `live.listPending`. Show refreshes the list, scrolls to the top and puts focus on the
	 * first row, where the new mail now is. Sticky, so it stays in sight while the owner reads
	 * further down. The count is announced from an always-mounted status region, `position: fixed` so it
	 * never stretches the scroll container.
	 */
	import { tick } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { live } from '$lib/inbox/live.svelte';
	import { newMessagesLabel } from '$lib/inbox/pulse';

	let busy = $state(false);
	let bar = $state<HTMLElement | null>(null);

	const pending = $derived(live.listPending);

	async function show() {
		if (busy) return;
		busy = true;
		const list = bar?.closest('section');
		try {
			await invalidateAll();
			live.listPending = 0;
			await tick();
			const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
			document
				.querySelector('[data-scroll-root]')
				?.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
			list?.querySelector<HTMLElement>('ul a')?.focus({ preventScroll: true });
		} finally {
			busy = false;
		}
	}
</script>

<div role="status" class="sr-only" style="position: fixed">
	{pending > 0 ? `${newMessagesLabel(pending)} in the inbox.` : ''}
</div>

{#if pending > 0}
	<div
		bind:this={bar}
		class="sticky top-0 z-10 flex items-center gap-3 border-b border-border bg-raised px-4 py-2 text-xs sm:px-6"
	>
		<span aria-hidden="true" class="text-accent-secondary">&gt;</span>
		<span class="min-w-0 flex-1 truncate font-semibold text-accent"
			>{newMessagesLabel(pending)}</span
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
