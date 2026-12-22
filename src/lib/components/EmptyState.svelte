<script lang="ts">
	/**
	 * Empty state (US-J03): a small contour island drawn in ASCII above the message, the chart's
	 * way of saying "nothing here but sea level". The art is decorative; the message carries the
	 * meaning.
	 */
	interface Props {
		message: string;
		subCopy?: string;
	}

	const { message, subCopy }: Props = $props();

	const island: string[] = [
		'      _.-~~~~-._      ',
		"   .-'  .-~~-.  '-.   ",
		"  /   .'  ..  '.   \\  ",
		' |   (   (  )   )   | ',
		"  \\   '.  ''  .'   /  ",
		"   '-._ '-~~-' _.-'   ",
		"       '~-....-~'     "
	];
</script>

<div class="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
	<!-- Surveyed in: each contour of the island is drawn in turn, outside in, then the words. -->
	<pre
		class="island mb-3 text-2xs leading-[1.15] text-border select-none"
		aria-hidden="true">{#each island as line, i (i)}<span
				class="block"
				style="--l: {Math.abs(i - 3)}">{line}</span
			>{/each}</pre>
	<p class="words text-sm font-semibold text-text-primary">{message}</p>
	{#if subCopy}
		<p class="words max-w-[42ch] text-xs text-text-muted">{subCopy}</p>
	{/if}
</div>

<style>
	@media (prefers-reduced-motion: no-preference) {
		.island span {
			animation: fade-in var(--duration-slow) var(--ease-standard) backwards;
			animation-delay: calc(160ms + (3 - var(--l)) * 70ms);
		}
		.words {
			animation: row-settle var(--duration-enter) var(--ease-standard) backwards;
			animation-delay: 380ms;
		}
	}
</style>
