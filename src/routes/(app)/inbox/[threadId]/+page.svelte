<script lang="ts">
	/**
	 * The thread reading view (US-G01): every visible message in the thread,
	 * oldest first.
	 *
	 * This renders full-width in the shell's main pane. US-F01/F02's notes
	 * anticipated an `inbox/+layout.svelte` list/detail split landing here, and
	 * it is deliberately *not* part of this story — see the note in
	 * `../+page.svelte` for why it needs the mark-read side effect resolved
	 * first.
	 */
	import { resolve } from '$app/paths';
	import ThreadMessage from './ThreadMessage.svelte';
	import { plate } from '$lib/ascii/plate';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>{data.subject || 'Thread'} — dusk inbox</title>
</svelte:head>

<!--
	Each message is its own raised plate (DESIGN.md): a conversation reads as stacked terraces,
	each casting its hachure shadow on the field between them.
-->
<section class="mx-auto flex w-full max-w-[860px] flex-col gap-7 px-3 pt-5 pb-16 sm:px-6 sm:pt-9">
	<header use:plate={1} class="plate px-4 py-4 sm:px-6 sm:py-5">
		<a
			href={resolve('/(app)/inbox')}
			class="text-xs text-text-muted transition-colors duration-fast ease-standard hover:text-accent"
		>
			<span aria-hidden="true">&lt;--&nbsp;</span>Inbox
		</a>
		<h1
			class="mt-3 text-base leading-snug font-semibold text-balance text-text-primary stretch-wide"
		>
			{data.subject || '(no subject)'}
		</h1>
		<p class="mt-1.5 text-xs text-text-muted">
			{data.messages.length}
			{data.messages.length === 1 ? 'message' : 'messages'}
		</p>
	</header>

	{#each data.messages as message (message.id)}
		<ThreadMessage threadId={data.threadId} {message} />
	{/each}
</section>
