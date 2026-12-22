<script lang="ts">
	interface Props {
		/** Number of pulsing placeholder rows to render for list-shaped content. */
		rows?: number;
	}

	const { rows = 3 }: Props = $props();

	// Iterate an explicit index array rather than `{#each { length: rows } as _, i}` —
	// the placeholder `_` trips @typescript-eslint/no-unused-vars in this config.
	const indices = $derived(Array.from({ length: rows }, (_, i) => i));
</script>

<!--
	Shaped like a thread row (DESIGN.md "Thread Row"), so content arriving in its place doesn't
	jump: the box and gutter columns, then the sender and time, the subject, the snippet, as bars
	on the raised band at the row's own height and padding.
-->
<div class="flex flex-col" role="status" aria-label="Loading">
	{#each indices as i (i)}
		<div
			class="flex border-b border-border/70 py-3 pr-3 motion-safe:animate-pulse sm:pr-4"
			style="animation-delay: {i * 120}ms"
		>
			<!-- The select-box column (w-10 / sm:w-12) plus the 1.25rem unread gutter. -->
			<span class="w-[3.75rem] shrink-0 sm:w-[4.25rem]"></span>
			<span class="flex min-w-0 flex-1 flex-col gap-[0.4rem] pt-1">
				<span class="flex items-center gap-3">
					<span class="h-3 w-32 bg-raised"></span>
					<span class="ml-auto h-2.5 w-12 bg-raised/70"></span>
				</span>
				<span class="mt-1 h-3 bg-raised/80" style="width: {62 - ((i * 17) % 25)}%"></span>
				<span class="h-2.5 bg-raised/50" style="width: {88 - ((i * 11) % 20)}%"></span>
			</span>
		</div>
	{/each}
</div>
