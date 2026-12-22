<script lang="ts">
	/**
	 * The one-shot "Sent" / "Draft discarded" notice (US-M03), shown on whatever
	 * page a send or discard redirected to. Mounted once by the `(app)` shell,
	 * which takes the notice out of its cookie (`server/outbound/flash.ts`).
	 *
	 * Deliberately local to compose for now: a shared toast component is being
	 * built separately in `src/lib/components/`, and this one is meant to fold into
	 * it. Until then it is the minimum the flow needs — one notice at a time, a
	 * link to the thread the mail landed in, a dismiss, and a timeout.
	 *
	 * A lifted plate (`use:plate={2}`) at the bottom of the screen, so it casts
	 * the chart's hachure shadow like the login card rather than a box shadow.
	 */
	import { onDestroy } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { plate } from '$lib/ascii/plate';

	type Flash = {
		id: string;
		kind: 'sent' | 'discarded';
		threadId: string | null;
		warning: string | null;
	};

	let { flash }: { flash: Flash | null } = $props();

	/** How long a plain notice stays. A warning stays until dismissed. */
	const VISIBLE_MS = 6000;

	// The notice on screen. Held separately from the prop because the layout data
	// is reloaded for unrelated reasons (the Drafts count), and the reload carries
	// `null` — that must not snatch away a notice the owner is reading.
	let shown = $state<Flash | null>(null);
	let lastId: string | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let hovered = false;

	function dismiss() {
		clearTimeout(timer);
		shown = null;
	}

	function arm() {
		clearTimeout(timer);
		if (shown && !shown.warning && !hovered) timer = setTimeout(dismiss, VISIBLE_MS);
	}

	$effect(() => {
		if (flash && flash.id !== lastId) {
			lastId = flash.id;
			shown = flash;
			arm();
		}
	});
	// Not the effect's own cleanup: that runs on every re-run, including the
	// `null` from an unrelated layout reload, and would cancel the timeout.
	onDestroy(() => clearTimeout(timer));

	// A reply lands on its own thread; a link back to the page already open is noise.
	const threadHref = $derived(
		shown?.kind === 'sent' && shown.threadId
			? resolve('/(app)/inbox/[threadId]', { threadId: shown.threadId })
			: null
	);
	const showLink = $derived(threadHref !== null && page.url.pathname !== threadHref);

	const message = $derived(
		shown?.kind === 'discarded'
			? 'Draft discarded.'
			: shown?.warning
				? 'Sent, with a problem.'
				: 'Sent.'
	);
</script>

<!--
	The live region is always in the document, empty when there is nothing to say:
	a region inserted with its text already inside is not reliably announced.
-->
<div
	role="status"
	class="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3 sm:bottom-6"
>
	{#if shown}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			use:plate={2}
			id="compose-toast"
			class="toast pointer-events-auto flex max-w-[min(34rem,100%)] items-start gap-3 plate px-4 py-3"
			onmouseenter={() => {
				hovered = true;
				clearTimeout(timer);
			}}
			onmouseleave={() => {
				hovered = false;
				arm();
			}}
			onfocusin={() => clearTimeout(timer)}
			onfocusout={arm}
		>
			<span
				aria-hidden="true"
				class="pt-px text-xs font-semibold {shown.kind === 'sent' && !shown.warning
					? 'text-success'
					: 'text-accent-secondary'}">{shown.kind === 'sent' ? '[ok]' : '[--]'}</span
			>
			<div class="min-w-0 flex-1 text-sm text-text-primary">
				<p>
					{message}
					{#if threadHref && showLink}
						<a
							href={threadHref}
							onclick={dismiss}
							class="ml-1 text-xs text-accent underline decoration-dotted underline-offset-2"
							>View message</a
						>
					{/if}
				</p>
				{#if shown.warning}
					<p class="mt-1 text-xs text-text-muted">{shown.warning}</p>
				{/if}
			</div>
			<button
				type="button"
				onclick={dismiss}
				aria-label="Dismiss"
				class="-mt-0.5 -mr-1.5 shrink-0 px-1.5 py-0.5 text-xs text-text-muted transition-colors duration-fast ease-standard hover:text-text-primary"
			>
				[x]
			</button>
		</div>
	{/if}
</div>

<style>
	@media (prefers-reduced-motion: no-preference) {
		.toast {
			animation: rise var(--duration) var(--ease-standard);
		}
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(8px);
		}
	}
</style>
