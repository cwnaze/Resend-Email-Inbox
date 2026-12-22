<script lang="ts">
	/**
	 * A checkbox drawn as `[ ]` / `[x]` / `[-]` (US-M06), for selecting thread rows.
	 *
	 * A real `<input type="checkbox">` underneath, transparent and stretched over the
	 * glyph, so it keeps native keyboard, screen reader and form behavior. The glyph
	 * follows the input's own `:checked` / `:indeterminate` state in CSS, so it is right
	 * with JavaScript off too (a checked row posts its id with the selection form).
	 */
	interface Props {
		checked: boolean;
		/** The accessible name: what checking it selects. */
		label: string;
		onclick: (event: MouseEvent & { currentTarget: HTMLInputElement }) => void;
		indeterminate?: boolean;
		disabled?: boolean;
		/** Form association, name and value: a row's box posts its thread id. */
		form?: string;
		name?: string;
		value?: string;
		/** Visible words beside the box (the select-all control's "Select all"). */
		text?: string;
	}

	const {
		checked,
		label,
		onclick,
		indeterminate = false,
		disabled = false,
		form,
		name,
		value,
		text
	}: Props = $props();
</script>

<label class="box" class:disabled>
	<input
		type="checkbox"
		{checked}
		{indeterminate}
		{disabled}
		{form}
		{name}
		{value}
		aria-label={label}
		{onclick}
	/>
	<span class="glyph" aria-hidden="true"
		><span class="bracket">[</span><span class="mark"></span><span class="bracket">]</span></span
	>
	{#if text}<span class="text">{text}</span>{/if}
</label>

<style>
	.box {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		user-select: none;
		-webkit-user-select: none;
		font-size: var(--text-sm);
		line-height: 1;
		/* A bigger hit area than the glyph, without moving it: a finger-sized target on a phone. */
		padding: 0.5rem;
		margin: -0.5rem;
	}
	.text {
		margin-left: 0.5rem;
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.box:hover .text {
		color: var(--color-text-primary);
	}
	.box.disabled {
		cursor: default;
		opacity: 0.5;
	}
	/* The real control: invisible but covering the glyph, so clicks, taps and focus land on it. */
	input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		cursor: inherit;
	}
	.glyph {
		display: inline-flex;
		white-space: pre;
		color: var(--color-text-muted);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	/* Survey gray at rest, not the neatline: a control's edge needs 3:1 against the plate. */
	.bracket {
		color: var(--color-text-muted);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.mark {
		display: inline-block;
		width: 1ch;
		text-align: center;
		font-weight: 700;
	}
	.mark::before {
		content: ' ';
	}
	.box:hover .bracket {
		color: var(--color-text-primary);
	}
	input:checked + .glyph .mark::before {
		content: 'x';
	}
	input:indeterminate + .glyph .mark::before {
		content: '-';
	}
	input:checked + .glyph,
	input:indeterminate + .glyph,
	input:checked + .glyph .bracket,
	input:indeterminate + .glyph .bracket {
		color: var(--color-accent-secondary);
	}
	input:focus-visible + .glyph {
		outline: 1px solid var(--color-accent);
		outline-offset: 2px;
	}
</style>
