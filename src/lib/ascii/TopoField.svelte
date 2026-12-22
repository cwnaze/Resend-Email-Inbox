<script lang="ts">
	/**
	 * The full-bleed ASCII contour field (DESIGN.md, the signature move). Mount once per page tree,
	 * behind everything: it is fixed, takes no pointer events, and is hidden from assistive tech.
	 * See `field.ts` for how it draws, and `plate.ts` for how raised plates cast their shadows on it.
	 */
	import { onMount } from 'svelte';
	import { mountField } from './field';

	let canvas: HTMLCanvasElement;

	onMount(() => {
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
		let unmount = mountField(canvas, { reducedMotion: reduced.matches });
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
	class="pointer-events-none fixed inset-0 -z-10 h-full w-full bg-background"
	aria-hidden="true"
></canvas>
