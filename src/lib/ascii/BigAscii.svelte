<script lang="ts">
	/**
	 * Big ASCII lettering, extruded: the face in `#`, and terrace steps behind it down and to the
	 * right (ochre `:`, then a muted `.`), each a band lower on the hypsometric ramp. Decorative
	 * (aria-hidden): put the real words in the surrounding heading, e.g.
	 * `<h1><span class="sr-only">Inbox</span><BigAscii text="inbox" /></h1>`.
	 *
	 * It fits its container: the size is the smaller of `max` and what lets every column fit. It
	 * never goes below MIN_PX; a word that would have to is split over two lines instead
	 * (`COM` / `POSE`), so on a phone it stays big lettering rather than speckle.
	 * On mount the lettering is inked like a plotter drawing a sheet (DESIGN.md "Motion", the
	 * focal moment of a page): a faint `+` pencil draft of the letters is there first, the face is
	 * inked over it column by column, left to right (a stepped clip, one step per glyph column),
	 * and the terrace steps slide out from behind the inked face. The face itself never moves.
	 * Reduced motion skips all of it: the lettering is simply there.
	 */
	import { extrude } from './font';

	let {
		text,
		depth = 2,
		max = 22,
		tone = 'primary',
		split
	}: {
		text: string;
		depth?: number;
		max?: number;
		tone?: 'primary' | 'accent';
		/** Where a stacked word breaks (a syllable: `com|pose` is 3). Defaults to the middle. */
		split?: number;
	} = $props();

	const MIN_PX = 9;
	/** Martian Mono at 112.5% width advances ~0.81em per glyph. */
	const ADVANCE = 0.81;
	const glyphs = { face: '#', steps: [':', '.'] };
	/** Inking speed: ms per glyph column, clamped so short and long words both read as one stroke. */
	const inkMs = (columns: number) => Math.round(Math.min(520, Math.max(280, columns * 13)));

	let width = $state(0);
	const whole = $derived(extrude(text, depth, glyphs));
	const cut = $derived(split ?? Math.ceil(text.length / 2));
	const halves = $derived([
		extrude(text.slice(0, cut), depth, glyphs),
		extrude(text.slice(cut), depth, glyphs)
	]);
	// Before the first measurement (server render) assume it fits; the client corrects at once.
	const stacked = $derived(width > 0 && text.length > 3 && width / (whole.cols * ADVANCE) < MIN_PX);
	const blocks = $derived(stacked ? halves : [whole]);
	const cols = $derived(Math.max(...blocks.map((b) => b.cols)));
</script>

<div class="fit" bind:clientWidth={width}>
	<div class="big" style="--cols: {cols}; --max: {max}px" aria-hidden="true">
		{#each blocks as art, b (b)}
			<div
				class="block"
				style="--ink-cols: {art.cols}; --ink-ms: {inkMs(art.cols)}ms; --ink-delay: {b *
					Math.round(inkMs(blocks[0].cols) * 0.6)}ms"
			>
				<pre class="layer draft">{art.layers[art.layers.length - 1].replaceAll('#', '+')}</pre>
				{#each art.layers as layer, i (i)}
					<pre
						class="layer"
						class:face={i === art.layers.length - 1}
						class:accent={tone === 'accent'}
						style="--step: {art.layers.length - 1 - i}">{layer}</pre>
				{/each}
			</div>
		{/each}
	</div>
</div>

<style>
	/* The container is the wrapper: an element can't size itself from its own container query. */
	.fit {
		container-type: inline-size;
		width: 100%;
	}
	.big {
		display: flex;
		flex-direction: column;
		gap: 0.35em;
		font-size: max(9px, min(var(--max), calc(100cqi / (var(--cols) * 0.81))));
		line-height: 0.92;
		font-stretch: 112.5%;
		font-weight: 700;
	}
	.block {
		display: grid;
	}
	.layer {
		grid-area: 1 / 1;
		margin: 0;
		font: inherit;
		white-space: pre;
		user-select: none;
	}
	/* Steps are set light, so the bold face stays the letter and the terraces read as its shadow. */
	.layer:not(.face) {
		font-weight: 300;
	}
	/* Terrace steps, back to front: a muted `.`, then ochre `:` under the face, then the face. */
	.layer {
		color: color-mix(in srgb, var(--color-text-muted) 60%, transparent);
	}
	.layer[style*='--step: 1'] {
		color: var(--color-accent-secondary);
	}
	.face {
		color: var(--color-text-primary);
	}
	.face.accent {
		color: var(--color-accent);
	}
	/* The pencil draft: only there while the face is being inked over it. */
	.draft {
		color: var(--color-border);
		font-weight: 300;
		visibility: hidden;
	}
	@media (prefers-reduced-motion: no-preference) {
		.face {
			animation: ink var(--ink-ms) steps(var(--ink-cols), end) both;
			animation-delay: var(--ink-delay);
		}
		.draft {
			visibility: visible;
			animation:
				undraft var(--ink-ms) steps(var(--ink-cols), end) both,
				fade-in 120ms linear both;
			animation-delay: var(--ink-delay);
		}
		.layer:not(.face, .draft) {
			animation: lift 520ms var(--ease-standard) both;
			animation-delay: calc(var(--ink-delay) + var(--ink-ms) * 0.45 + var(--step) * 50ms);
		}
	}
	/* The face is uncovered one glyph column at a time; the draft is consumed by the same edge. */
	@keyframes ink {
		from {
			clip-path: inset(0 100% 0 0);
		}
		to {
			clip-path: inset(0 0 0 0);
		}
	}
	@keyframes undraft {
		from {
			clip-path: inset(0 0 0 0);
		}
		to {
			clip-path: inset(0 0 0 100%);
		}
	}
	@keyframes lift {
		from {
			transform: translate(calc(var(--step) * -0.81em), calc(var(--step) * -0.92em));
			opacity: 0;
		}
	}
</style>
