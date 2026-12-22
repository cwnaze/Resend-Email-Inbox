<script lang="ts">
	/**
	 * Renders the app's one toast (US-M01). Mount once, in the `(app)` shell; anything shows a toast
	 * through `toast.show(...)` from `./toast.svelte.ts` (contract in `docs/notes/ui.md`).
	 *
	 * A slip lifted one band above the plates (raised face, neatline, `use:plate={2}` so it casts a
	 * hachure shadow where it sits over open ground), bottom-left from `sm`, full-width on a phone.
	 * It reads like a line in a log: an ochre `>` prompt, the message, then a bracketed action.
	 *
	 * The countdown is a hairline draining along the bottom edge; hovering or focusing the toast
	 * pauses both the line and the timer, so reaching for Undo can't race the close. Under reduced
	 * motion the line isn't drawn (the timer still runs).
	 *
	 * Accessibility: the message is announced through an always-mounted `role="status"` region (a
	 * live region has to exist before its text changes to be read), and the buttons sit outside it so
	 * "Undo, button" isn't read as part of the announcement (same rule as `ErrorMessage`). Focus is
	 * never moved to the toast: it would yank a keyboard user out of the list.
	 */
	import { fly } from 'svelte/transition';
	import { quintOut } from 'svelte/easing';
	import { plate } from '$lib/ascii/plate';
	import { toast } from './toast.svelte';

	const current = $derived(toast.current);

	let paused = $state(false);
	let busy = $state(false);

	// The timer. Not reactive state: the effect re-runs when the toast or `paused` changes, and its
	// cleanup banks the time already spent, so pausing and resuming carry the remainder over.
	let shownId = 0;
	let remaining = 0;

	$effect(() => {
		const shown = current;
		const isPaused = paused;
		if (!shown) return;
		if (shown.id !== shownId) {
			shownId = shown.id;
			remaining = shown.duration;
		}
		if (isPaused) return;
		const startedAt = performance.now();
		const timer = setTimeout(() => toast.dismiss(shown.id), remaining);
		return () => {
			clearTimeout(timer);
			remaining = Math.max(0, remaining - (performance.now() - startedAt));
		};
	});

	// A toast that closes under the pointer never sees `pointerleave`; start the next one unpaused.
	$effect.pre(() => {
		void current?.id;
		paused = false;
		busy = false;
	});

	async function runAction() {
		const shown = current;
		if (!shown?.action || busy) return;
		busy = true;
		try {
			await shown.action.run();
		} finally {
			busy = false;
			// Close it unless `run` already put up a follow-up toast.
			toast.dismiss(shown.id);
		}
	}
</script>

<div
	class="pointer-events-none fixed inset-x-3 bottom-3 z-50 flex justify-center sm:right-auto sm:bottom-6 sm:left-6 sm:justify-start"
>
	<div role="status" aria-live="polite" class="sr-only">{current?.message ?? ''}</div>

	{#if current}
		{#key current.id}
			<div
				use:plate={2}
				role="group"
				aria-label="Notification"
				transition:fly={{ y: 10, duration: 200, easing: quintOut }}
				onpointerenter={() => (paused = true)}
				onpointerleave={() => (paused = false)}
				onfocusin={() => (paused = true)}
				onfocusout={() => (paused = false)}
				class="toast pointer-events-auto relative flex w-full max-w-[30rem] min-w-0 items-center gap-2 border border-border bg-raised py-2 pr-1.5 pl-3 text-sm sm:w-auto sm:min-w-[18rem]"
				class:paused
				style="--toast-ms: {current.duration}ms"
			>
				<span aria-hidden="true" class="text-accent-secondary">&gt;</span>
				<p
					aria-hidden="true"
					class="min-w-0 flex-1 {current.tone === 'danger' ? 'text-danger' : 'text-text-primary'}"
				>
					{current.message}
				</p>
				{#if current.action}
					<button type="button" class="action" disabled={busy} onclick={runAction}>
						<span aria-hidden="true">[</span>{busy ? '…' : current.action.label}<span
							aria-hidden="true">]</span
						>
					</button>
				{/if}
				<button
					type="button"
					class="dismiss"
					aria-label="Dismiss notification"
					onclick={() => toast.dismiss(current.id)}
				>
					<span aria-hidden="true">x</span>
				</button>
				<span class="drain" aria-hidden="true"></span>
			</div>
		{/key}
	{/if}
</div>

<style>
	.action {
		flex-shrink: 0;
		padding: 0.25rem 0.5rem;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--color-accent);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.action span {
		color: var(--color-accent-secondary);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.action:hover:not(:disabled) span {
		color: var(--color-accent);
	}
	.action:disabled {
		color: var(--color-text-muted);
	}
	.dismiss {
		flex-shrink: 0;
		padding: 0.25rem 0.5rem;
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.dismiss:hover {
		color: var(--color-text-primary);
	}
	/* The countdown: an ochre hairline along the bottom neatline, draining right to left. */
	.drain {
		display: none;
	}
	@media (prefers-reduced-motion: no-preference) {
		.drain {
			display: block;
			position: absolute;
			right: -1px;
			bottom: -1px;
			left: -1px;
			height: 1px;
			background: var(--color-accent-secondary);
			transform-origin: left;
			animation: drain var(--toast-ms) linear forwards;
		}
		.paused .drain {
			animation-play-state: paused;
		}
	}
	@keyframes drain {
		from {
			transform: scaleX(1);
		}
		to {
			transform: scaleX(0);
		}
	}
</style>
