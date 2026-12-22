<script lang="ts">
	/**
	 * The thread view's error boundary (US-G01): an unknown thread id, or a
	 * thread whose every message is soft-deleted, `error(404)`s in the load and
	 * lands here.
	 *
	 * Scoped to this route rather than to the `(app)` group so the copy can be
	 * specific ("this thread", not "this page") and can offer the one action that
	 * actually helps — going back to the list. It renders inside the app shell,
	 * because only the *page* load failed; the layout's session check passed.
	 */
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import ErrorMessage from '$lib/components/ErrorMessage.svelte';
	import BigAscii from '$lib/ascii/BigAscii.svelte';
	import { plate } from '$lib/ascii/plate';

	const isMissing = $derived(page.status === 404);
</script>

<div class="mx-auto w-full max-w-[560px] px-3 pt-9 pb-16 sm:px-6">
	<section use:plate={1} class="flex flex-col items-center plate px-4 pt-8 pb-6 text-center">
		<div class="w-full max-w-[260px]">
			<BigAscii text={isMissing ? '404' : 'oops'} tone="accent" />
		</div>
		{#if isMissing}
			<EmptyState
				message="This thread isn’t here"
				subCopy="It may have been deleted, or the link may be out of date."
			/>
		{:else}
			<div class="py-8">
				<ErrorMessage
					message={page.error?.message ?? 'Something went wrong loading this thread.'}
				/>
			</div>
		{/if}

		<a
			href={resolve('/(app)/inbox')}
			class="text-xs text-text-primary transition-colors duration-fast ease-standard hover:text-accent"
		>
			<span class="text-accent-secondary" aria-hidden="true">&lt;--&nbsp;</span>Back to inbox
		</a>
	</section>
</div>
