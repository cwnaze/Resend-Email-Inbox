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
	 */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ThemeToggle from '$lib/components/ThemeToggle.svelte';
	// Compose's own notice for now (US-M03); to be unified with the shared toast.
	import SentToast from './compose/SentToast.svelte';
	import type { LayoutData } from './$types';

	let { children, data }: { children: import('svelte').Snippet; data: LayoutData } = $props();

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
					: 'inbox'
	);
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

		<!--
			On a phone the sections outgrow the band (US-M03 added Drafts), so the nav is the
			one part that gives: it shrinks and scrolls sideways under the mark rather than
			pushing Compose and Log out off the screen. Never wraps — the band is one line.
		-->
		<nav
			bind:this={nav}
			aria-label="Sections"
			class="nav relative flex min-w-0 items-center overflow-x-auto"
		>
			<a
				href={resolve('/inbox')}
				aria-current={section === 'inbox' ? 'page' : undefined}
				class="nav-link"
			>
				Inbox
			</a>
			<a
				href={resolve('/(app)/contacts')}
				aria-current={section === 'contacts' ? 'page' : undefined}
				class="nav-link"
			>
				Contacts
			</a>
			<!--
			Drafts (US-M03), with how many are waiting. The count is a muted number
			after the word, not a badge: a draft is the owner's own unfinished work,
			not something new that asks for attention, so it never takes ember.
		-->
			<a
				href={resolve('/(app)/drafts')}
				aria-current={section === 'drafts' ? 'page' : undefined}
				class="nav-link"
			>
				Drafts{#if data.draftCount > 0}<span class="sr-only">,</span><span
						class="ml-1 text-2xs text-text-muted">{data.draftCount}</span
					><span class="sr-only"> waiting</span>{/if}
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

	<main data-scroll-root class="min-w-0 flex-1 overflow-y-auto">
		{@render children()}
	</main>
</div>

<SentToast flash={data.composeFlash} />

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
	.nav-link {
		position: relative;
		flex-shrink: 0;
		white-space: nowrap;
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
