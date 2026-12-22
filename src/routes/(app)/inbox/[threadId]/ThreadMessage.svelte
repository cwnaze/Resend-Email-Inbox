<script lang="ts">
	/**
	 * One message inside a thread (US-G01).
	 *
	 * A raised plate of its own (DESIGN.md), so a conversation stacks like
	 * terraces: sender and time, then the addresses, then the body at a reading
	 * measure, then attachments, then the actions.
	 *
	 * Body rendering (US-G02) is **not** an either/or: the load can send an HTML body
	 * (rendered by `EmailHtmlBody` in a sandboxed iframe), a plain-text body, or
	 * both. Both happens when the HTML has no readable text of its own — a frame
	 * whose content can't be vouched for is shown *with* the text beneath it, so a
	 * message can never become unreachable because a tracking pixel talked the load
	 * into preferring markup that renders blank. Neither happens only when there is
	 * genuinely nothing to show, and then the "no body" line is the honest answer.
	 *
	 * Nothing in this file uses `{@html}` — stored markup is never injected into
	 * *this* document, only into the sandboxed one.
	 */
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import EmailHtmlBody from './EmailHtmlBody.svelte';
	import AttachmentList from './AttachmentList.svelte';
	import { plate } from '$lib/ascii/plate';

	// Narrower than the load's message shape — `svelte/no-unused-props` (correctly)
	// rejects declaring a field this component doesn't use. `id` is read as of
	// US-G04: it is the delete form's `emailId`.
	interface Props {
		/** Passed straight through to `AttachmentList`, which needs it to build a download href. */
		threadId: string;
		message: {
			id: string;
			sender: string;
			fromEmail: string;
			to: string;
			cc: string;
			receivedAt: Date;
			timestamp: string;
			html: string | null;
			blockedImageCount: number;
			body: string;
			attachments: { id: string; filename: string; size: string }[];
			/** Whether Reply all would copy anyone Reply does not (US-M03). */
			canReplyAll: boolean;
		};
	}

	const { threadId, message }: Props = $props();

	// Only worth a second line when the display name isn't already the address.
	const showAddress = $derived(message.sender !== message.fromEmail);

	// The reply link's href (US-H03). Built here rather than inline because
	// `resolve()` has no query-string form and `svelte/no-navigation-without-resolve`
	// only accepts either a bare `resolve(...)` call or a value already typed as
	// `ResolvedPathname` — the rule's own sanctioned shape for a path that has been
	// resolved and then decorated. The path itself still goes through `resolve`,
	// which is what the repo rule is actually protecting; only the query is
	// appended, and the id is percent-encoded on the way in.
	const replyHref = $derived(
		`${resolve('/(app)/compose')}?replyTo=${encodeURIComponent(message.id)}` as ResolvedPathname
	);

	// Reply all (US-M03), the same shape again: compose reads every recipient of
	// this row server-side and pre-fills To with the sender, Cc with the rest.
	const replyAllHref = $derived(
		`${resolve('/(app)/compose')}?replyAll=${encodeURIComponent(message.id)}` as ResolvedPathname
	);

	// Forward (US-H04), built the same way and carrying the same single thing: the
	// message id. The recipient is left for the owner to choose, and the subject,
	// the quoted original and the attachments that ride along are all re-read from
	// this row server-side.
	const forwardHref = $derived(
		`${resolve('/(app)/compose')}?forwardOf=${encodeURIComponent(message.id)}` as ResolvedPathname
	);
</script>

<!--
	A recipient list wraps between addresses, never inside one; only an address longer than the
	line itself breaks (`overflow-wrap: anywhere`).
-->
{#snippet addresses(list: string)}
	<!-- `{', '}`, not literal text: Svelte trims the space at an {#if} edge, so it vanished. -->
	<!-- eslint-disable-next-line svelte/no-useless-mustaches -->
	{#each list.split(/,\s*/) as address, i (i)}{#if i > 0}{', '}{/if}<span
			class="inline-block max-w-full [overflow-wrap:anywhere]">{address}</span
		>{/each}
{/snippet}

<article use:plate={1} class="plate px-4 py-5 sm:px-6">
	<header class="flex flex-col gap-1.5 border-b border-border/70 pb-3">
		<div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
			<h3 class="min-w-0 text-sm font-semibold text-text-primary">{message.sender}</h3>
			<time datetime={message.receivedAt.toISOString()} class="shrink-0 text-2xs text-text-muted">
				{message.timestamp}
			</time>
		</div>

		<dl class="flex flex-col gap-0.5 text-xs text-text-muted stretch-condensed">
			{#if showAddress}
				<div class="flex gap-1.5">
					<dt class="w-[4ch] shrink-0 text-accent-secondary">from</dt>
					<dd class="min-w-0 [overflow-wrap:anywhere]">{message.fromEmail}</dd>
				</div>
			{/if}
			{#if message.to}
				<div class="flex gap-1.5">
					<dt class="w-[4ch] shrink-0 text-accent-secondary">to</dt>
					<dd class="min-w-0">{@render addresses(message.to)}</dd>
				</div>
			{/if}
			{#if message.cc}
				<div class="flex gap-1.5">
					<dt class="w-[4ch] shrink-0 text-accent-secondary">cc</dt>
					<dd class="min-w-0">{@render addresses(message.cc)}</dd>
				</div>
			{/if}
		</dl>
	</header>

	{#if message.html}
		<EmailHtmlBody
			html={message.html}
			blockedImageCount={message.blockedImageCount}
			title={`Message from ${message.sender}`}
		/>
	{/if}

	<!--
		Preformatted so the message's own line breaks survive (`whitespace-pre-wrap`
		also wraps to the reading measure). `break-words` stops a long unbroken URL
		from forcing horizontal scroll.
	-->
	{#if message.body && !message.html}
		<pre
			class="mt-4 max-w-[68ch] text-sm leading-relaxed break-words whitespace-pre-wrap text-text-primary">{message.body}</pre>
	{:else if message.body}
		<!--
			Both bodies are present, which means the HTML has no readable text of its
			own and the frame may be showing little or nothing. Collapsed and labelled
			rather than concatenated: dumped straight under the frame it reads as the
			same message twice, with nothing to tell a reader — or a screen reader —
			which is which. Closed by default because the frame is usually the better
			rendering; open is one click away when it isn't.
		-->
		<details class="mt-3 max-w-[68ch]">
			<summary
				class="cursor-pointer text-xs text-text-muted transition-colors duration-fast ease-standard hover:text-accent"
			>
				Plain-text version
			</summary>
			<pre
				class="mt-2 text-sm leading-relaxed break-words whitespace-pre-wrap text-text-primary">{message.body}</pre>
		</details>
	{/if}

	{#if !message.html && !message.body}
		<p class="mt-4 text-sm text-text-muted">This message has no body.</p>
	{/if}

	<!--
		Below the body, per the story: an attachment is what the message came *with*,
		not part of what it says. Rendered only when there is at least one — a
		"0 attachments" heading on every message would be noise, and most messages
		have none. A message whose attachments all failed to upload at ingest (that
		is best-effort, see `inbound/attachments.ts`) has no rows here and correctly
		shows nothing.
	-->
	{#if message.attachments.length > 0}
		<AttachmentList {threadId} attachments={message.attachments} />
	{/if}

	<!--
		Delete (US-G04). A plain `method="POST"` form with no `use:enhance`: the
		action re-runs the page load, so the message leaves the view either way, and
		a delete that keeps working with JavaScript off is worth more here than
		avoiding the reload. It is the message *id* that is posted, not its index —
		an index would be silently wrong the moment two tabs disagree about the
		thread. The action is deliberately below the body and the attachments: it acts
		on the message above it, and it must not sit where a reader aiming for a link
		can hit it.

		`aria-label` names the message the button acts on, because a thread renders one
		"Delete" per message and "Delete, button" ×3 is not a choice a screen-reader
		user can make.
	-->
	<footer class="mt-5 -mb-1 flex flex-wrap justify-end gap-1 border-t border-border/70 pt-3">
		<!--
			Reply (US-H03). A plain GET link, not a form: opening the compose screen
			pre-filled changes nothing, so it must be safe to prefetch, bookmark and
			middle-click. The *only* thing it carries is this message's id — compose
			re-reads the recipient, subject, quoted text and thread from the row.

			`aria-label` names the message for the same reason Delete's does: a thread
			renders one of each per message.
		-->
		<a href={replyHref} aria-label={`Reply to message from ${message.sender}`} class="action">
			<span aria-hidden="true">[</span>Reply<span aria-hidden="true">]</span>
		</a>
		<!--
			Reply all (US-M03): beside Reply, and only when it would reach someone Reply
			does not — a message to the owner alone has no "all" to reply to.
		-->
		{#if message.canReplyAll}
			<a
				href={replyAllHref}
				aria-label={`Reply all to message from ${message.sender}`}
				class="action"
			>
				<span aria-hidden="true">[</span>Reply&nbsp;all<span aria-hidden="true">]</span>
			</a>
		{/if}
		<!--
			Forward (US-H04). A GET link like Reply, for the same reasons — opening a
			pre-filled compose screen changes nothing — and carrying only this
			message's id.
		-->
		<a href={forwardHref} aria-label={`Forward message from ${message.sender}`} class="action">
			<span aria-hidden="true">[</span>Forward<span aria-hidden="true">]</span>
		</a>
		<form method="POST" action="?/deleteMessage">
			<input type="hidden" name="emailId" value={message.id} />
			<button
				type="submit"
				aria-label={`Delete message from ${message.sender}`}
				class="action danger"
			>
				<span aria-hidden="true">[</span>Delete<span aria-hidden="true">]</span>
			</button>
		</form>
	</footer>
</article>

<style>
	.action {
		padding: 0.25rem 0.5rem;
		font-size: var(--text-xs);
		color: var(--color-text-primary);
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
	.action.danger:hover span {
		color: var(--color-danger);
	}
</style>
