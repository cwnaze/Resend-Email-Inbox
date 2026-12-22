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

	const island = [
		'      _.-~~~~-._      ',
		"   .-'  .-~~-.  '-.   ",
		"  /   .'  ..  '.   \\  ",
		' |   (   (  )   )   | ',
		"  \\   '.  ''  .'   /  ",
		"   '-._ '-~~-' _.-'   ",
		"       '~-....-~'     "
	].join('\n');
</script>

<div class="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
	<pre
		class="mb-3 text-2xs leading-[1.15] text-border select-none"
		aria-hidden="true">{island}</pre>
	<p class="text-sm font-semibold text-text-primary">{message}</p>
	{#if subCopy}
		<p class="max-w-[42ch] text-xs text-text-muted">{subCopy}</p>
	{/if}
</div>
