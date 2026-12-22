<script lang="ts">
	import './layout.css';
	import favicon from '$lib/assets/favicon.svg';
	import { initTheme } from '$lib/theme.svelte';
	import TopoField from '$lib/ascii/TopoField.svelte';

	let { children } = $props();

	initTheme();
</script>

<svelte:head><link rel="icon" href={favicon} /></svelte:head>
<!-- The contour chart every screen sits on (DESIGN.md): fixed, behind everything, decorative. -->
<TopoField />
{@render children()}
