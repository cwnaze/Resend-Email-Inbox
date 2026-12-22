<script lang="ts">
	/**
	 * App shell for every route under the (app) group: a sunken top band (wordmark, navigation,
	 * Compose, Log out) over the routed content, with no horizontal scroll down to 375px.
	 *
	 * The band and the main pane are transparent over the contour field (root `+layout.svelte`);
	 * pages put their content on raised plates (`use:plate`). `<main>` is the scroll container and
	 * carries `data-scroll-root`, which the field reads for its scroll parallax.
	 *
	 * History worth keeping: US-J02's placeholder search and fixed thread-list column both left
	 * this file (US-F04, US-F01): they belong to the inbox subtree, and `/contacts` must not
	 * inherit them. Compose (US-H01) and Contacts (US-I01) stay here because every route should
	 * offer them from the same place. The logout button is the first `form` and first
	 * `button[type=submit]` in the document, so page-level checks scope their selectors.
	 *
	 * US-M01 moved mail navigation into a second, thinner band: the mailboxes (Inbox, Starred,
	 * Sent, Archive, Trash), data-driven from `MAILBOXES`, with the Inbox's unread count from the
	 * layout load. The top band's `Inbox` link left with it; Contacts stays up top. The mailbox
	 * band is on every `(app)` route (jump to Trash from Contacts) and brackets a mailbox only
	 * while you are in mail. It also mounts the app's one `Toaster`.
	 */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ThemeToggle from '$lib/components/ThemeToggle.svelte';
	import Toaster from '$lib/components/Toaster.svelte';
	import {
		MAILBOXES,
		MAILBOX_PARAM,
		mailboxLabel,
		mailboxSearch,
		parseMailbox
	} from '$lib/inbox/mailbox';

	let { children, data } = $props();

	const section = $derived(
		page.url.pathname.startsWith('/contacts')
			? 'contacts'
			: page.url.pathname.startsWith('/compose')
				? 'compose'
				: 'mail'
	);

	// The thread page carries `?box=` too, so a thread keeps its mailbox bracketed.
	const currentMailbox = $derived(
		section === 'mail' ? parseMailbox(page.url.searchParams.get(MAILBOX_PARAM)) : null
	);

	// Page data overrides layout data, so the thread view's post-mark-read recount wins here.
	const inboxUnread = $derived((page.data.mailboxCounts ?? data.mailboxCounts)?.inboxUnread ?? 0);
</script>

<div class="flex h-dvh min-w-0 flex-col text-text-primary">
	<header
		class="flex h-14 shrink-0 items-center gap-0.5 border-b border-border bg-sunken/85 px-2 backdrop-blur-[2px] sm:gap-2 sm:px-5"
	>
		<a
			href={resolve('/inbox')}
			class="group mr-auto flex shrink-0 items-baseline gap-1.5 text-sm font-bold tracking-tight text-text-primary stretch-wide"
		>
			<span
				aria-hidden="true"
				class="text-accent-secondary transition-colors duration-fast ease-standard group-hover:text-accent"
				>/\/\</span
			>
			<!-- On a phone the mark alone: the full wordmark plus four controls won't fit 375px. -->
			<span class="sr-only sm:not-sr-only">inbox</span>
		</a>

		<nav aria-label="Sections" class="flex items-center">
			<a
				href={resolve('/(app)/contacts')}
				aria-current={section === 'contacts' ? 'page' : undefined}
				class="nav-link"
			>
				Contacts
			</a>
		</nav>

		<a
			href={resolve('/(app)/compose')}
			aria-current={section === 'compose' ? 'page' : undefined}
			class="group ml-1 shrink-0 border border-accent bg-accent/10 px-2 py-1.5 text-xs font-semibold text-accent transition-colors duration-fast ease-standard hover:bg-accent hover:text-accent-ink sm:ml-2 sm:px-3"
		>
			<span aria-hidden="true">[</span><span aria-hidden="true" class="hidden sm:inline"
				>+&nbsp;</span
			>Compose<span aria-hidden="true">]</span>
		</a>

		<!-- The daylight chart lives behind this (DESIGN.md); compact on a phone. -->
		<div class="shrink-0"><ThemeToggle /></div>

		<form method="POST" action="/api/auth/logout" class="shrink-0">
			<button
				type="submit"
				class="px-1.5 py-1.5 text-xs text-text-muted transition-colors duration-fast ease-standard hover:text-danger sm:px-3"
			>
				Log out
			</button>
		</form>
	</header>

	<!--
		The mailboxes. Real links (the mailbox is URL state, like the filter), bracketed like the
		section nav. Scrolls sideways inside itself if a future mailbox ever outgrows a phone, so
		the page never does.
	-->
	<nav
		aria-label="Mailboxes"
		class="flex h-10 shrink-0 [scrollbar-width:none] items-center overflow-x-auto border-b border-border/70 bg-sunken/60 px-2 backdrop-blur-[2px] sm:px-4"
	>
		{#each MAILBOXES as mailbox (mailbox)}
			<a
				href="{resolve('/(app)/inbox')}{mailboxSearch(mailbox)}"
				aria-current={mailbox === currentMailbox ? 'page' : undefined}
				class="nav-link shrink-0"
			>
				{mailboxLabel(mailbox)}{#if mailbox === 'inbox' && inboxUnread > 0}<span
						class="ml-1.5 font-semibold text-accent"
						>{inboxUnread}<span class="sr-only"> unread</span></span
					>{/if}
			</a>
		{/each}
	</nav>

	<main data-scroll-root class="min-w-0 flex-1 overflow-y-auto">
		{@render children()}
	</main>

	<Toaster />
</div>

<style>
	.nav-link {
		position: relative;
		padding: 0.375rem 0.625rem;
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.nav-link:hover {
		color: var(--color-text-primary);
	}
	/* The current section is bracketed, the way a chart's legend marks the sheet you're on. */
	.nav-link[aria-current='page'] {
		color: var(--color-text-primary);
	}
	.nav-link[aria-current='page']::before,
	.nav-link[aria-current='page']::after {
		position: absolute;
		top: 0.375rem;
		color: var(--color-accent-secondary);
	}
	.nav-link[aria-current='page']::before {
		content: '[';
		left: 0;
	}
	.nav-link[aria-current='page']::after {
		content: ']';
		right: 0;
	}
	@media (max-width: 420px) {
		.nav-link {
			padding-inline: 0.45rem;
		}
	}
</style>
