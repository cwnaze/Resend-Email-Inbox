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
	import { navigating, page } from '$app/state';
	import { onNavigate } from '$app/navigation';
	import ThemeToggle from '$lib/components/ThemeToggle.svelte';
	import Toaster from '$lib/components/Toaster.svelte';
	import {
		MAILBOXES,
		MAILBOX_PARAM,
		mailboxLabel,
		mailboxSearch,
		parseMailbox
	} from '$lib/inbox/mailbox';
	// Compose's one-shot notice after a send or discard (US-M03), shown through the shared toast.
	import SentToast from './compose/SentToast.svelte';
	// The live inbox (US-M08): polling, the tab title and favicon badge, new-mail notices.
	import LiveMail from './LiveMail.svelte';
	import { live } from '$lib/inbox/live.svelte';
	// Keyboard shortcuts (US-M07): the one keydown handler and the `?` overlay, plus the band's hint.
	import Shortcuts from '$lib/shortcuts/Shortcuts.svelte';
	import ShortcutsHint from '$lib/shortcuts/ShortcutsHint.svelte';
	import type { LayoutData } from './$types';

	let { children, data }: { children: import('svelte').Snippet; data: LayoutData } = $props();

	// Route changes are continuous, not a hard cut (DESIGN.md "Motion"): the old page lifts off
	// in a view transition of `<main>` alone (`view-transition-name: page`) while the bands and the
	// field stay live, and the new page makes its own entrance. `onNavigate` runs once the new
	// page's data is in, so the frozen moment is only the render. Same-page changes (filter,
	// search, Load more, a list refresh) are not route changes and get no transition: the rows
	// themselves answer those. Under reduced motion the old page simply goes.
	onNavigate((navigation) => {
		if (!document.startViewTransition || !navigation.to || !navigation.from) return;
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const from = navigation.from.url;
		const to = navigation.to.url;
		const sameView =
			from.pathname === to.pathname &&
			from.searchParams.get(MAILBOX_PARAM) === to.searchParams.get(MAILBOX_PARAM);
		if (sameView) return;
		return new Promise((ready) => {
			document.startViewTransition(async () => {
				ready();
				await navigation.complete;
			});
		});
	});

	// The survey line: a slow navigation (a thread on a cold function) draws an ochre line under
	// the bands, so a click is answered at once. Shown only past 150ms, so quick ones show nothing.
	let slow = $state(false);
	$effect(() => {
		if (!navigating.to) {
			slow = false;
			return;
		}
		const timer = setTimeout(() => (slow = true), 150);
		return () => clearTimeout(timer);
	});

	let nav = $state<HTMLElement | null>(null);
	// On a phone the nav may be scrolled; keep the current section in view.
	// After the webfont is in: measured against the fallback face, "in view" is wrong.
	$effect(() => {
		void section;
		const current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
		if (!nav || !current) return;
		const strip = nav;
		void document.fonts.ready.then(() => {
			const overshoot = current.offsetLeft + current.offsetWidth - strip.clientWidth;
			strip.scrollLeft = Math.max(0, overshoot + 14);
		});
	});

	const section = $derived(
		page.url.pathname.startsWith('/contacts')
			? 'contacts'
			: page.url.pathname.startsWith('/drafts')
				? 'drafts'
				: page.url.pathname.startsWith('/compose')
					? 'compose'
					: 'mail'
	);

	// The thread page carries `?box=` too, so a thread keeps its mailbox bracketed.
	const currentMailbox = $derived(
		section === 'mail' ? parseMailbox(page.url.searchParams.get(MAILBOX_PARAM)) : null
	);

	// Page data overrides layout data, so the thread view's post-mark-read recount wins here. Once
	// the live inbox (US-M08) has a number, from a load or a poll, whichever came last, it wins.
	const inboxUnread = $derived(
		live.inboxUnread ?? (page.data.mailboxCounts ?? data.mailboxCounts)?.inboxUnread ?? 0
	);
</script>

<div class="flex h-dvh min-w-0 flex-col text-text-primary">
	<header
		class="flex h-14 shrink-0 items-center gap-0.5 border-b border-border bg-sunken/85 px-2 backdrop-blur-[2px] sm:gap-2 sm:px-5"
	>
		<a
			href={resolve('/inbox')}
			class="mark mr-auto flex shrink-0 items-baseline gap-1.5 text-sm font-bold tracking-tight text-text-primary stretch-wide"
		>
			<!-- The mark is a contour in section; on hover the wave travels one glyph along. -->
			<span aria-hidden="true" class="wave"><span>/\/\/</span></span>
			<!-- On a phone the mark alone: the full wordmark plus four controls won't fit 375px. -->
			<span class="sr-only sm:not-sr-only">inbox</span>
		</a>

		<!--
			On a phone the sections can outgrow the band, so the nav is the one part that gives: it shrinks and scrolls sideways under the mark rather than
			pushing Compose and Log out off the screen. Never wraps — the band is one line.
		-->
		<nav
			bind:this={nav}
			aria-label="Sections"
			class="nav relative flex min-w-0 items-center overflow-x-auto"
		>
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
			class="btn-primary ml-1 shrink-0 px-2 py-1.5 text-xs sm:ml-2 sm:px-3"
		>
			<span aria-hidden="true">[</span><span aria-hidden="true" class="hidden sm:inline"
				>+&nbsp;</span
			>Compose<span aria-hidden="true">]</span>
		</a>

		<!-- The daylight chart lives behind this (DESIGN.md); compact on a phone. -->
		<div class="shrink-0"><ThemeToggle /></div>

		<form method="POST" action="/api/auth/logout" class="shrink-0">
			<button type="submit" class="nav-link logout">Log out</button>
		</form>
	</header>

	<!--
		The mailboxes. Real links (the mailbox is URL state, like the filter), bracketed like the
		section nav. Scrolls sideways inside itself if a future mailbox ever outgrows a phone, so
		the page never does.
	-->
	<nav
		aria-label="Mailboxes"
		class="relative flex h-10 shrink-0 [scrollbar-width:none] items-center overflow-x-auto border-b border-border/70 bg-sunken/60 px-2 backdrop-blur-[2px] sm:px-4"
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
			{#if mailbox === 'sent'}
				<!--
					Drafts (US-M03) sits with the mailboxes, after Sent, with how many are waiting. The
					count is a muted number, not a badge: a draft is the owner's own unfinished work,
					not something new that asks for attention, so it never takes ember.
				-->
				<a
					href={resolve('/(app)/drafts')}
					aria-current={section === 'drafts' ? 'page' : undefined}
					class="nav-link shrink-0"
				>
					Drafts{#if data.draftCount > 0}<span class="sr-only">,</span><span
							class="ml-1.5 text-text-muted">{data.draftCount}</span
						><span class="sr-only"> waiting</span>{/if}
				</a>
			{/if}
		{/each}
		<ShortcutsHint />
	</nav>

	<!-- The survey line (see `slow`): decorative; the page itself carries the outcome. -->
	<div class="survey" class:on={slow} aria-hidden="true"></div>

	<main data-scroll-root class="page min-w-0 flex-1 overflow-y-auto">
		{@render children()}
	</main>

	<Toaster />
	<Shortcuts />
</div>

<SentToast flash={data.composeFlash} />
<LiveMail />

<style>
	.nav {
		scrollbar-width: none;
	}
	/* A soft right edge says "more this way" when the sections are scrolled off. */
	@media (max-width: 639px) {
		.nav {
			mask-image: linear-gradient(to right, #000 calc(100% - 14px), transparent);
		}
	}
	.nav::-webkit-scrollbar {
		display: none;
	}
	.page {
		view-transition-name: page;
	}
	.nav-link {
		position: relative;
		flex-shrink: 0;
		white-space: nowrap;
		padding: 0.375rem 0.625rem;
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.nav-link:is(:hover, :focus-visible) {
		color: var(--color-text-primary);
	}
	/*
	 * The current section is bracketed, the way a chart's legend marks the sheet you're on. The
	 * brackets are always there, folded in and transparent: hovering or focusing a link slides
	 * them in faintly (a preview of "you'd be here"), and the current one holds them in ochre.
	 * Empty alt text, so a screen reader hears the word alone (`aria-current` says "current").
	 */
	.nav-link::before,
	.nav-link::after {
		position: absolute;
		top: 0.375rem;
		color: var(--color-accent-secondary);
		opacity: 0;
		transition:
			opacity var(--duration-fast) var(--ease-standard),
			transform var(--duration) var(--ease-quart),
			color var(--duration-fast) var(--ease-standard);
	}
	.nav-link::before {
		content: '[' / '';
		left: 0;
		transform: translateX(0.35em);
	}
	.nav-link::after {
		content: ']' / '';
		right: 0;
		transform: translateX(-0.35em);
	}
	.nav-link:is(:hover, :focus-visible)::before,
	.nav-link:is(:hover, :focus-visible)::after {
		opacity: 0.55;
		transform: none;
	}
	.nav-link:active::before,
	.nav-link:active::after {
		opacity: 1;
	}
	.nav-link[aria-current='page'] {
		color: var(--color-text-primary);
	}
	.nav-link[aria-current='page']::before,
	.nav-link[aria-current='page']::after {
		opacity: 1;
		transform: none;
	}
	.logout:is(:hover, :focus-visible),
	.logout:is(:hover, :focus-visible)::before,
	.logout:is(:hover, :focus-visible)::after {
		color: var(--color-danger);
	}
	/* The mark: a 5-glyph wave seen through a 4-glyph window, slid one glyph on hover. */
	.wave {
		display: inline-block;
		width: 4ch;
		overflow: hidden;
		color: var(--color-accent-secondary);
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.wave > span {
		display: inline-block;
		transition: transform var(--duration-slow) var(--ease-quart);
	}
	.mark:is(:hover, :focus-visible) .wave {
		color: var(--color-accent);
	}
	.mark:is(:hover, :focus-visible) .wave > span {
		transform: translateX(-1ch);
	}
	/* The survey line under the bands while a slow navigation loads. */
	.survey {
		position: relative;
		z-index: 5;
		height: 0;
		overflow: visible;
		pointer-events: none;
	}
	.survey::after {
		content: '';
		position: absolute;
		top: -1px;
		left: 0;
		width: 100%;
		height: 1px;
		background: var(--color-accent-secondary);
		transform: scaleX(0);
		transform-origin: left;
		opacity: 0;
		transition: opacity var(--duration) var(--ease-standard);
	}
	.survey.on::after {
		opacity: 1;
		animation: survey 1.4s var(--ease-standard) infinite;
	}
	@keyframes survey {
		0% {
			transform: scaleX(0);
			transform-origin: left;
		}
		50% {
			transform: scaleX(1);
			transform-origin: left;
		}
		50.01% {
			transform: scaleX(1);
			transform-origin: right;
		}
		100% {
			transform: scaleX(0);
			transform-origin: right;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		/* Still a clear "working on it": a steady line rather than a moving one. */
		.survey.on::after {
			animation: none;
			transform: none;
		}
	}
	@media (max-width: 420px) {
		.nav-link {
			padding-inline: 0.45rem;
		}
	}
</style>
