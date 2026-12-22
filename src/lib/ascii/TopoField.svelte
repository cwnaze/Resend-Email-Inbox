<script lang="ts">
	/**
	 * The full-bleed ASCII contour field (DESIGN.md, the signature move). Mount once per page tree,
	 * behind everything: it is fixed, takes no pointer events, and is hidden from assistive tech.
	 * See `field.ts` for how it draws, and `plate.ts` for how raised plates cast their shadows on it.
	 */
	import { onMount } from 'svelte';
	import { mountField } from './field';

	let canvas: HTMLCanvasElement;

	// The field surfaces once its first frame is drawn (the ground under it is the same color, so
	// until then the chart is simply bare), rather than popping in at hydration.
	let ready = $state(false);

	onMount(() => {
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
		let unmount = mountField(canvas, { reducedMotion: reduced.matches });
		requestAnimationFrame(() => (ready = true));
		const onChange = () => {
			unmount();
			unmount = mountField(canvas, { reducedMotion: reduced.matches });
		};
		reduced.addEventListener('change', onChange);
		return () => {
			reduced.removeEventListener('change', onChange);
			unmount();
		};
	});
</script>

<canvas
	bind:this={canvas}
	class="field pointer-events-none fixed inset-0 -z-10 h-full w-full bg-background"
	class:ready
	aria-hidden="true"
></canvas>

<style>
	.field {
		opacity: 0;
		transition: opacity var(--duration-focal) var(--ease-standard);
	}
	.field.ready {
		opacity: 1;
	}
</style>
