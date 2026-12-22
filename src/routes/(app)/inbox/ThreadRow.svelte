<script lang="ts">
	/**
	 * One thread in the inbox list (US-F01).
	 *
	 * A row on the inbox plate (DESIGN.md): sender and time on the first line,
	 * subject on the second, the snippet condensed and muted on the third. A
	 * hairline divider, not a card.
	 *
	 * Unread threads carry an ember `*` in the gutter and full-weight text;
	 * read threads step down to the muted tone (US-F02). The gutter keeps its
	 * width either way, so marking a thread read never shifts its text.
	 */
	import { resolve } from '$app/paths';
	import { relativeTime } from '$lib/inbox/format';

	let {
		thread
	}: {
		thread: {
			id: string;
			subject: string;
			sender: string;
			senderEmail: string;
			snippet: string;
			messageCount: number;
			isRead: boolean;
			lastMessageAt: Date;
		};
	} = $props();

	// Recomputed on render rather than ticked on a timer: a relative label this
	// coarse ("2h ago") does not need a per-second interval for every row.
	const timestamp = $derived(relativeTime(thread.lastMessageAt));
</script>

<!--
	`preload-data="tap"` overrides the app-wide `hover` default from `app.html`
	on pur<!--
	`preload-data="tap"` overrides the app-wide `hover` default from `app.html`
	on purpose: this link's load marks the thread read (US-F02), so preloading
	on hover would clear the unread state of every row the pointer crosses.
-->
<a
	href={resolve('/(app)/inbox/[threadId]', { threadId: thread.id })}
	data-sveltekit-preload-data="tap"
	class="row group grid grid-cols-[1.5rem_minmax(0,1fr)] border-b border-border/70 px-2 py-3 transition-colors duration-fast ease-standard hover:bg-raised focus-visible:bg-raised focus-visible:outline-offset-[-2px] sm:px-4"
>
	<span class="pt-px text-center text-sm font-bold text-accent" aria-hidden="true">
		{#if !thread.isRead}*{:else}<span
				class="text-border transition-colors duration-fast ease-standard group-hover:text-text-muted"
				>.</span
			>{/if}
	</span>

	<div class="min-w-0">
		<!-- The marker is decorative, so the unread state needs a text equivalent too. -->
		{#if !thread.isRead}
			<span class="sr-only">Unread.</span>
		{/if}

		<div class="flex items-baseline gap-3">
			<span
				title={thread.senderEmail}
				class="min-w-0 flex-1 truncate text-sm {thread.isRead
					? 'font-normal text-text-muted'
					: 'font-semibold text-text-primary'}"
			>
				{thread.sender}
			</span>
			{#if thread.messageCount > 1}
				<span
					class="shrink-0 border border-border px-1 text-2xs text-text-muted"
					title="{thread.messageCount} messages">{thread.messageCount}</span
				>
			{/if}
			<time
				datetime={thread.lastMessageAt.toISOString()}
				class="shrink-0 text-2xs text-text-muted {thread.isRead ? '' : 'text-text-primary'}"
			>
				{timestamp}
			</time>
		</div>

		<p
			class="mt-1 truncate text-sm {thread.isRead
				? 'text-text-muted'
				: 'font-medium text-text-primary'}"
		>
			{thread.subject}
		</p>

		{#if thread.snippet}
			<p class="mt-1 truncate text-xs text-text-muted stretch-condensed">
				{thread.snippet}
			</p>
		{/if}
	</div>
</a>
