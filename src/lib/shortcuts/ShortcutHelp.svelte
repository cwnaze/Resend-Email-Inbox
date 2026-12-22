<script lang="ts">
	/**
	 * The `?` help overlay (US-M07): every registered shortcut, grouped by where it works, on a
	 * plate lifted over the chart.
	 *
	 * A native modal `<dialog>` (`showModal`), so the page behind is inert and focus stays inside
	 * (the close button takes it on open); Escape closes it natively and focus goes back where it
	 * was. Open state is `shortcutHelp.open`, shared with the shell's `[?] shortcuts` hint.
	 *
	 * Depth is drawn, not shaded (DESIGN.md's Drawn Depth Rule): the scrim hides the field, so the
	 * plate brings its own hachure, a block of `/` set one row down and two columns right on the
	 * shadow footprint, the same offset `use:plate` draws for a lifted plate.
	 *
	 * The list is read from the registry, so a binding a feature registers later shows up here.
	 */
	import BigAscii from '$lib/ascii/BigAscii.svelte';
	import {
		SHORTCUT_SCOPES,
		keyLabel,
		shortcutHelp,
		shortcuts,
		type Shortcut
	} from './registry.svelte';

	let dialog = $state<HTMLDialogElement | null>(null);

	$effect(() => {
		if (!dialog) return;
		if (shortcutHelp.open && !dialog.open) dialog.showModal();
		else if (!shortcutHelp.open && dialog.open) dialog.close();
	});

	const groups = $derived(
		SHORTCUT_SCOPES.map(({ scope, title }) => ({
			scope,
			title,
			items: shortcuts().filter((s: Shortcut) => s.scope === scope && !s.hidden)
		})).filter((g) => g.items.length > 0)
	);

	// A modal dialog makes the page inert, but Tab can still leave for the browser's own chrome;
	// keep it cycling inside (the close button and the scrollable list).
	function trapTab(event: KeyboardEvent) {
		if (event.key !== 'Tab' || !dialog) return;
		const stops = [...dialog.querySelectorAll<HTMLElement>('button, [tabindex="0"]')];
		if (stops.length === 0) return;
		const at = stops.indexOf(document.activeElement as HTMLElement);
		const next = event.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
		event.preventDefault();
		stops[next].focus();
	}

	// Enough slashes to fill the footprint at any size the dialog can take; clipped by overflow.
	const HACHURE = '/'.repeat(6000);
</script>

<dialog
	bind:this={dialog}
	aria-labelledby="kb-help-title"
	class="help"
	onclose={() => (shortcutHelp.open = false)}
	onkeydown={trapTab}
	onclick={(event) => {
		// A click on the scrim (the dialog box itself, outside the plate) closes it.
		if (event.target === dialog) shortcutHelp.open = false;
	}}
>
	<div class="hachure" aria-hidden="true">{HACHURE}</div>

	<div class="face plate">
		<header class="flex items-start justify-between gap-4 px-4 pt-5 sm:px-6 sm:pt-6">
			<h2 id="kb-help-title" class="w-full max-w-[300px]">
				<span class="sr-only">Keyboard shortcuts</span>
				<BigAscii text="keys" max={12} />
			</h2>
			<button
				type="button"
				class="act act-quiet shrink-0"
				onclick={() => (shortcutHelp.open = false)}
				aria-label="Close keyboard shortcuts"
			>
				esc
			</button>
		</header>
		<p class="px-4 pt-3 pb-4 text-xs text-text-muted sm:px-6">
			Single keys, no modifier. They rest while you type in a field.
		</p>

		<div
			class="grid gap-x-8 gap-y-5 border-t border-border/70 px-4 pt-4 pb-5 sm:px-6 md:grid-cols-2"
		>
			{#each groups as group (group.scope)}
				<section class:wide={group.scope === 'global'}>
					<h3 class="label">{group.title}</h3>
					<dl class="rows" class:two={group.scope === 'global'}>
						{#each group.items as item, r (item.id)}
							<div class="row" style="--r: {r}">
								<dt class="keys">
									{#each item.keys as combo, c (combo)}
										{#if c > 0}<span class="or">or</span>{/if}
										{#each combo.split(' ') as step, s (s)}
											{#if s > 0}<span class="or">then</span>{/if}
											<kbd>{keyLabel(step)}</kbd>
										{/each}
									{/each}
								</dt>
								<dd class="text-sm text-text-primary">{item.label}</dd>
							</div>
						{/each}
					</dl>
				</section>
			{/each}
		</div>
	</div>
</dialog>

<style>
	.help {
		/* The dialog box is only a positioning frame: the plate and its hachure are its children. */
		width: min(52rem, calc(100vw - 1.5rem));
		max-width: none;
		max-height: calc(100dvh - 2.5rem);
		margin: auto;
		padding: 0 1.4rem 1.3rem 0;
		overflow: visible;
		border: 0;
		background: transparent;
		color: var(--color-text-primary);
	}
	.help::backdrop {
		background: color-mix(in srgb, var(--color-sunken) 72%, transparent);
	}
	.face {
		position: relative;
		max-height: calc(100dvh - 3.8rem);
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	/* The drawn shadow: the footprint in hachure shade, slashes over it, one row down, two columns right. */
	.hachure {
		position: absolute;
		inset: 1.3rem 0 0 1.4rem;
		overflow: hidden;
		background: var(--dt-hachure);
		color: var(--dt-field-contour);
		font-size: 13px;
		line-height: 1.3rem;
		white-space: normal;
		word-break: break-all;
		overflow-wrap: anywhere;
		line-break: anywhere;
		user-select: none;
		pointer-events: none;
	}
	@media (prefers-reduced-motion: no-preference) {
		.help[open] .face {
			animation: settle var(--duration-slow) var(--ease-standard);
		}
		/* The shadow lands with the plate: it inks in a beat behind the face. */
		.help[open] .hachure {
			animation: fade-in var(--duration-slow) var(--ease-standard) 60ms backwards;
		}
		.help[open]::backdrop {
			animation: fade-in var(--duration) linear;
		}
		/* The legend is printed onto the plate a row at a time, capped. */
		.help[open] .row {
			animation: row-settle var(--duration-enter) var(--ease-standard) backwards;
			animation-delay: calc(120ms + min(var(--r, 0), 12) * 18ms);
		}
	}
	/* The plate settles onto its shadow: it starts a hair up and left, where the light comes from. */
	@keyframes settle {
		from {
			transform: translate(-6px, -6px);
			opacity: 0;
		}
	}
	.label {
		margin-bottom: 0.5rem;
		font-size: var(--text-2xs);
		letter-spacing: 0.025em;
		text-transform: uppercase;
		color: var(--color-accent-secondary);
	}
	.wide {
		grid-column: 1 / -1;
	}
	.rows {
		display: grid;
		gap: 0.375rem;
	}
	@media (min-width: 768px) {
		.rows.two {
			grid-template-columns: 1fr 1fr;
			column-gap: 2rem;
		}
	}
	.row {
		display: grid;
		grid-template-columns: 6.5rem minmax(0, 1fr);
		align-items: baseline;
		gap: 0.75rem;
	}
	.keys {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.25rem;
	}
	kbd {
		display: inline-block;
		min-width: 1.4rem;
		padding: 0 0.3rem;
		border: 1px solid var(--color-border);
		background: var(--color-background);
		font: inherit;
		font-size: var(--text-xs);
		font-weight: 600;
		line-height: 1.25rem;
		text-align: center;
		color: var(--color-text-primary);
	}
	/* A legend row answers the pointer: its keys lift a hair and warm, like a key about to be hit. */
	kbd {
		transition:
			border-color var(--duration-fast) var(--ease-standard),
			color var(--duration-fast) var(--ease-standard),
			transform var(--duration-fast) var(--ease-quart);
	}
	.row:hover kbd {
		border-color: var(--color-accent-secondary);
		color: var(--color-accent-secondary);
		transform: translateY(-1px);
	}
	.row dd {
		transition: color var(--duration-fast) var(--ease-standard);
	}
	.or {
		font-size: var(--text-2xs);
		color: var(--color-text-muted);
	}
</style>
