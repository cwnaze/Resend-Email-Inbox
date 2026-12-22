<script lang="ts">
	import ThemeToggle from '$lib/components/ThemeToggle.svelte';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import Skeleton from '$lib/components/Skeleton.svelte';
	import ErrorMessage from '$lib/components/ErrorMessage.svelte';
	import BigAscii from '$lib/ascii/BigAscii.svelte';
	import { plate } from '$lib/ascii/plate';

	let retryCount = $state(0);

	const palette = [
		{ name: 'sunken', class: 'bg-sunken' },
		{ name: 'background', class: 'bg-background' },
		{ name: 'surface', class: 'bg-surface' },
		{ name: 'raised', class: 'bg-raised' },
		{ name: 'border', class: 'bg-border' },
		{ name: 'text-primary', class: 'bg-text-primary' },
		{ name: 'text-muted', class: 'bg-text-muted' },
		{ name: 'accent', class: 'bg-accent' },
		{ name: 'accent-ink', class: 'bg-accent-ink' },
		{ name: 'accent-secondary', class: 'bg-accent-secondary' },
		{ name: 'success', class: 'bg-success' },
		{ name: 'danger', class: 'bg-danger' }
	];

	const radii = [
		{ name: 'plates: square (0px)', class: 'rounded' },
		{ name: 'every radius token is 0', class: 'rounded-lg' }
	];
</script>

<svelte:head>
	<title>dusk // inbox — design tokens</title>
</svelte:head>

<main class="min-h-screen p-8 text-text-primary">
	<div use:plate={1} class="mx-auto flex max-w-3xl flex-col gap-8 plate p-6">
		<header class="flex items-center justify-between gap-6">
			<h1 class="w-full max-w-[420px]">
				<span class="sr-only">Design tokens</span>
				<BigAscii text="tokens" />
			</h1>
			<ThemeToggle />
		</header>

		<section>
			<h2 class="mb-3 text-sm font-medium text-text-muted">Palette</h2>
			<ul class="grid grid-cols-2 gap-3 sm:grid-cols-4">
				{#each palette as swatch (swatch.name)}
					<li class="flex flex-col gap-2">
						<div class="h-16 rounded border border-border {swatch.class}"></div>
						<span class="text-xs text-text-muted">{swatch.name}</span>
					</li>
				{/each}
			</ul>
		</section>

		<section>
			<h2 class="mb-3 text-sm font-medium text-text-muted">Typography</h2>
			<p class="text-sm">Martian Mono, one family for everything: body at 87.5% width.</p>
			<p class="text-xs text-text-muted stretch-condensed">
				Condensed (82%) for dense data — 2026-07-23T12:00:00Z · casey@example.com · thread_9f2a
			</p>
			<p class="mt-2 text-base font-semibold stretch-wide">
				Wide (112.5%) for display and headings
			</p>
		</section>

		<section>
			<h2 class="mb-3 text-sm font-medium text-text-muted">Radius scale</h2>
			<div class="flex gap-4">
				{#each radii as radius (radius.name)}
					<div class="flex flex-col items-center gap-2">
						<div class="h-12 w-12 border border-accent bg-surface {radius.class}"></div>
						<span class="text-xs text-text-muted">{radius.name}</span>
					</div>
				{/each}
			</div>
		</section>

		<section>
			<h2 class="mb-3 text-sm font-medium text-text-muted">Shared states</h2>
			<div class="flex flex-col gap-6">
				<div>
					<p class="mb-2 text-xs text-text-muted">EmptyState</p>
					<div class="rounded border border-border bg-surface">
						<EmptyState message="Nothing here yet" subCopy="New messages will show up here." />
					</div>
				</div>
				<div>
					<p class="mb-2 text-xs text-text-muted">Skeleton</p>
					<div class="rounded border border-border bg-background p-3">
						<Skeleton rows={3} />
					</div>
				</div>
				<div>
					<p class="mb-2 text-xs text-text-muted">
						ErrorMessage (retry count: {retryCount})
					</p>
					<div class="rounded border border-border bg-surface p-3">
						<ErrorMessage message="Couldn't load this thread." onRetry={() => (retryCount += 1)} />
					</div>
				</div>
			</div>
		</section>

		<section>
			<h2 class="mb-3 text-sm font-medium text-text-muted">Motion</h2>
			<button
				type="button"
				class="w-fit rounded border border-border bg-surface px-4 py-2 text-sm transition-colors duration-fast ease-standard hover:border-accent hover:text-accent"
			>
				Hover me (120ms ease-out)
			</button>
		</section>
	</div>
</main>
