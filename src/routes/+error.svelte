<script lang="ts">
	/**
	 * Any error outside a route's own error page (an unknown URL, most often), on the chart like
	 * everything else rather than SvelteKit's bare default: the status in big lettering on a plate,
	 * the message, and a way back. Errors under `inbox/[threadId]` keep their own page.
	 */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import BigAscii from '$lib/ascii/BigAscii.svelte';
	import { plate } from '$lib/ascii/plate';
	import EmptyState from '$lib/components/EmptyState.svelte';

	const missing = $derived(page.status === 404);
</script>

<svelte:head>
	<title>{missing ? 'Not found' : 'Error'} — Inbox</title>
</svelte:head>

<main class="flex min-h-dvh items-center justify-center p-5 text-text-primary">
	<section
		use:plate={1}
		class="enter-plate flex w-full max-w-[460px] flex-col items-center plate px-4 pt-8 pb-6 text-center"
	>
		<h1 class="w-full max-w-[220px]">
			<span class="sr-only">{missing ? 'Page not found' : `Error ${page.status}`}</span>
			<BigAscii text={String(page.status)} tone="accent" />
		</h1>
		<EmptyState
			message={missing ? 'Nothing is charted here' : 'Something went wrong'}
			subCopy={missing
				? 'The link may be out of date.'
				: (page.error?.message ?? 'Try again in a moment.')}
		/>
		<a href={resolve('/inbox')} class="link-hachure text-xs">
			<span class="arrow" aria-hidden="true">&lt;--&nbsp;</span>Back to inbox
		</a>
	</section>
</main>
