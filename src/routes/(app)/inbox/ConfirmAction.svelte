<script lang="ts">
	/**
	 * A destructive action behind an in-place confirmation (US-M01): Empty trash on the list,
	 * Delete forever on a trashed thread.
	 *
	 * A `<details>` disclosure, not a modal: the question opens under the control that asked it,
	 * works with JavaScript off (the form inside is a plain POST that carries `confirm=yes`, which
	 * the server requires), and nothing else on the page is blocked. Escape or Cancel closes it and
	 * returns focus to the control.
	 */
	import type { Snippet } from 'svelte';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { enhance } from '$app/forms';

	interface Props {
		/** The control's word, e.g. "Empty trash". */
		label: string;
		/** The question, naming what will be destroyed and that it can't be undone. */
		question: string;
		/** The form action URL (`threadActionSearch(...)`). */
		action: string;
		/** Runs with the confirm form; receives a `close` to fold the question away. */
		submit: (close: () => void) => SubmitFunction;
		/** Hidden inputs the action needs besides `confirm` (the thread id). */
		children?: Snippet;
		/** Which edge the question's slip aligns to. */
		align?: 'left' | 'right';
	}

	const { label, question, action, submit, children, align = 'right' }: Props = $props();

	let details: HTMLDetailsElement | undefined = $state();
	let summary: HTMLElement | undefined = $state();

	function close() {
		if (!details?.open) return;
		details.open = false;
		summary?.focus();
	}
</script>

<svelte:document
	onkeydown={(event) => {
		if (event.key === 'Escape' && details?.open && details.contains(document.activeElement))
			close();
	}}
/>

<details bind:this={details} class="confirm">
	<summary bind:this={summary} class="act act-quiet act-danger">
		{label}
	</summary>
	<form
		method="POST"
		{action}
		use:enhance={submit(close)}
		class="panel"
		class:left={align === 'left'}
	>
		<input type="hidden" name="confirm" value="yes" />
		{@render children?.()}
		<p class="text-xs leading-relaxed text-text-primary">{question}</p>
		<div class="mt-3 flex justify-end gap-1">
			<button type="button" class="act" onclick={close}> Cancel </button>
			<button type="submit" class="act act-destroy">
				{label}
			</button>
		</div>
	</form>
</details>

<style>
	.confirm {
		position: relative;
	}
	summary {
		list-style: none;
		cursor: pointer;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	/* The question drops below the control on a slip lifted one band above the plate. */
	.panel {
		position: absolute;
		top: calc(100% + 0.25rem);
		right: 0;
		z-index: 20;
		width: min(22rem, calc(100vw - 2rem));
		padding: 0.75rem;
		background: var(--color-raised);
		border: 1px solid var(--color-border);
		animation: slip-open var(--duration) var(--ease-standard);
	}
	.panel.left {
		right: auto;
		left: 0;
	}
</style>
