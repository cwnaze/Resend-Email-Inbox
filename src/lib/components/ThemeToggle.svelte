<script lang="ts">
	import { themeState, toggleTheme } from '$lib/theme.svelte';

	const label = $derived(
		themeState.current === 'light' ? 'Switch to dark theme' : 'Switch to light theme'
	);
</script>

<button
	type="button"
	onclick={toggleTheme}
	aria-label={label}
	title={label}
	class="px-1 py-1.5 text-xs text-text-muted transition-colors duration-fast ease-standard hover:text-text-primary md:px-2"
>
	<!-- Full word from md up; on a phone an ASCII sun `*` or crescent `)` keeps the bar on one line. -->
	<span class="hidden md:inline">{themeState.current === 'light' ? '[day]' : '[night]'}</span>
	<span aria-hidden="true" class="md:hidden">{themeState.current === 'light' ? '[*]' : '[)]'}</span>
</button>
