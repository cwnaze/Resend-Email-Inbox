<script lang="ts">
	/**
	 * The Drafts list (US-M03): what the owner started writing and has not sent.
	 *
	 * Same plate, header and hairline rows as the inbox and contacts lists, so it
	 * reads as the same kind of sheet. Each row opens the draft in compose
	 * (`/compose?draft=<id>`, which restores its fields, files and reply/forward
	 * context); Discard asks first, as URL state (`?discard=<id>`).
	 */
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import BigAscii from '$lib/ascii/BigAscii.svelte';
	import { plate } from '$lib/ascii/plate';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import ErrorMessage from '$lib/components/ErrorMessage.svelte';
	import { relativeTime } from '$lib/inbox/format';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const draftsHref = resolve('/(app)/drafts');
	const composeHref = resolve('/(app)/compose');

	// `resolve()` has no query-string form; resolve the path, then decorate it
	// (the `replyHref` pattern in `ThreadMessage.svelte`).
	function openHref(id: string): ResolvedPathname {
		return `${composeHref}?draft=${encodeURIComponent(id)}` as ResolvedPathname;
	}
	function confirmHref(id: string): ResolvedPathname {
		return `${draftsHref}?discard=${encodeURIComponent(id)}` as ResolvedPathname;
	}

	const modeLabel = { reply: 're', replyAll: 're all', forward: 'fwd' } as const;
	const modeTitle = { reply: 'Reply', replyAll: 'Reply all', forward: 'Forward' } as const;
</script>

<svelte:head>
	<title>Drafts — Inbox</title>
</svelte:head>

<div class="mx-auto w-full max-w-[860px] px-3 pt-5 pb-16 sm:px-6 sm:pt-9">
	<section use:plate={1} class="flex min-h-[60vh] flex-col plate">
		<header
			class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-border px-4 pt-5 pb-4 sm:px-6 sm:pt-6"
		>
			<h1 class="w-full max-w-[540px]">
				<span class="sr-only">Drafts</span>
				<BigAscii text="drafts" split={3} />
			</h1>
			<p class="text-xs text-text-muted">
				{data.drafts.length}
				{data.drafts.length === 1 ? 'draft' : 'drafts'}
			</p>
		</header>

		{#if form?.error}
			<div class="px-4 pt-3 sm:px-6"><ErrorMessage message={form.error} /></div>
		{/if}

		{#if data.drafts.length === 0}
			<div class="flex flex-1 items-center justify-center p-8">
				<EmptyState
					message="No drafts"
					subCopy="Anything you start writing is saved here until you send or discard it."
				/>
			</div>
		{:else}
			<ul class="flex flex-col">
				{#each data.drafts as draft (draft.id)}
					{@const confirming = data.confirmingId === draft.id}
					<li
						class="group grid grid-cols-[minmax(0,1fr)_auto] items-start border-b border-border/70 transition-colors duration-fast ease-standard focus-within:bg-raised hover:bg-raised"
					>
						<a
							href={openHref(draft.id)}
							class="block min-w-0 py-3 pr-2 pl-4 focus-visible:outline-offset-[-2px] sm:pl-6"
						>
							<span class="flex items-baseline gap-3">
								<span class="min-w-0 flex-1 truncate text-sm text-text-primary">
									{draft.recipients}
								</span>
								{#if draft.mode}
									<span
										title={modeTitle[draft.mode]}
										class="shrink-0 border border-border px-1 text-2xs text-text-muted"
										>{modeLabel[draft.mode]}</span
									>
								{/if}
								<time
									datetime={draft.updatedAt.toISOString()}
									class="shrink-0 text-2xs text-text-muted"
								>
									{relativeTime(draft.updatedAt)}
								</time>
							</span>
							<span
								class="mt-1 block truncate text-sm {draft.subject
									? 'font-medium text-text-primary'
									: 'text-text-muted'}"
							>
								{draft.subject || '(no subject)'}
							</span>
							{#if draft.snippet || draft.attachmentCount > 0}
								<span class="mt-1 flex items-baseline gap-2 text-xs text-text-muted">
									{#if draft.snippet}
										<span class="min-w-0 flex-1 truncate stretch-condensed">{draft.snippet}</span>
									{/if}
									{#if draft.attachmentCount > 0}
										<span class="ml-auto shrink-0"
											>+{draft.attachmentCount}
											{draft.attachmentCount === 1 ? 'file' : 'files'}</span
										>
									{/if}
								</span>
							{/if}
						</a>

						<!--
						Discard is two steps and the first is a link: `?discard=<id>` renders
						this row's confirmation, so a stray click deletes nothing and the whole
						flow works without JavaScript.
					-->
						<div class="flex items-center gap-1 py-2.5 pr-3 sm:pr-5">
							{#if confirming}
								<form method="POST" action="?/discard" class="flex flex-wrap items-center gap-1">
									<input type="hidden" name="id" value={draft.id} />
									<span class="sr-only">Discard this draft?</span>
									<!-- svelte-ignore a11y_autofocus -->
									<button
										type="submit"
										autofocus
										aria-label={`Confirm: discard draft to ${draft.recipients}`}
										class="action danger-strong"
									>
										<span aria-hidden="true">[</span>Discard<span aria-hidden="true">]</span>
									</button>
									<a href={draftsHref} class="action">
										<span aria-hidden="true">[</span>Keep<span aria-hidden="true">]</span>
									</a>
								</form>
							{:else}
								<a
									href={confirmHref(draft.id)}
									data-sveltekit-noscroll
									aria-label={`Discard draft to ${draft.recipients}`}
									class="action danger"
								>
									<span aria-hidden="true">[</span>Discard<span aria-hidden="true">]</span>
								</a>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>

<style>
	.action {
		padding: 0.25rem 0.5rem;
		font-size: var(--text-xs);
		color: var(--color-text-primary);
		white-space: nowrap;
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.action span {
		color: var(--color-accent-secondary);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.action:hover,
	.action:hover span {
		color: var(--color-accent);
	}
	.action.danger {
		color: var(--color-text-muted);
	}
	.action.danger:hover,
	.action.danger:hover span,
	.action.danger-strong,
	.action.danger-strong span {
		color: var(--color-danger);
	}
	.action.danger-strong:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}
</style>
