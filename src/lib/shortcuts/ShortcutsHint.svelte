<script lang="ts">
	/**
	 * The discreet way in to the shortcuts (US-M07): `[?] shortcuts` at the end of the shell's
	 * mailbox band. Opens the same overlay `?` does. Only shown where there is a keyboard to use
	 * (a fine pointer that can hover); a phone gets nothing it can't use.
	 */
	import { shortcutHelp } from './registry.svelte';
</script>

<button
	type="button"
	class="hint"
	aria-haspopup="dialog"
	aria-keyshortcuts="?"
	onclick={() => (shortcutHelp.open = true)}
>
	<span aria-hidden="true" class="key">[?]</span> shortcuts
</button>

<style>
	.hint {
		display: none;
		flex-shrink: 0;
		margin-left: auto;
		padding: 0.375rem 0.625rem;
		font-size: var(--text-2xs);
		white-space: nowrap;
		color: var(--color-text-muted);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.key {
		color: var(--color-accent-secondary);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.hint:hover,
	.hint:hover .key {
		color: var(--color-accent);
	}
	@media (hover: hover) and (pointer: fine) and (min-width: 640px) {
		.hint {
			display: inline-block;
		}
	}
</style>
